/**
 * What this machine is, for the Machines page (lib/machine-info): its name,
 * cores, load, memory and GPUs. Read from the OS each heartbeat; GPUs from
 * `nvidia-smi` where it is installed, looked up once and kept, because a GPU
 * does not come and go between heartbeats. Never throws: a field it cannot
 * read is left out, and the page says "unknown".
 */
import os from 'os'
import { existsSync, readFileSync, statfsSync } from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import type { MachineGpu, MachineInfo } from '@/lib/machine-info'
import { readMachineMemory, stoppedLanes, warnedLanes } from './box-watch'
import { isHealCheckTab } from '@/lib/heal-check'
import { endedSessions } from './session-ends'
import { lastHealCheck } from './heal-check'
import { restartWaitingOn } from './restart-waiting'
import { memoryRemedy, newSessionHold } from './lane-census'
import { keptWorktrees } from './kept-worktrees'
import { containerCounts, lastCleanupRecord } from './machine-cleanup'
import {
  SOFTWARE_PROBES,
  SOFTWARE_REREAD_MS,
  versionIn,
  type MachineSoftware,
  ollamaModels,
} from '@/lib/machines/software'
import { readSessionCensus } from './session-census'
import { readWorkQueue } from './work-queue'
import { laneLimits, laneMemoryLimits } from '@/lib/agent-execution/lane-admission'
import { boxMemoryCapBytes } from '@/lib/agent-execution/box-watch'
import { agentDetectTtlMs } from '@/lib/agent-registry'
import { providerProbeIntervalMs } from '@/lib/agents/provider-inventory'
import { injectPickupMs } from '@/lib/inject-pickup'
import { readProductSwap, swapGrowthTracker } from '@/lib/product-swap'
import { execFileSync } from 'child_process'

let gpus: MachineGpu[] | null = null

function readGpus(): Promise<MachineGpu[]> {
  return new Promise((resolve) => {
    execFile(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { timeout: 5_000 },
      (error, stdout) => {
        if (error) return resolve([])
        resolve(
          String(stdout)
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => {
              const [name, mem] = l.split(',').map((s) => s.trim())
              const memoryMb = Number(mem)
              return { name: name ?? 'GPU', memoryMb: Number.isFinite(memoryMb) ? memoryMb : null }
            }),
        )
      },
    )
  })
}

/** MemAvailable on Linux (what can be used without swapping); freemem elsewhere. */
function availableMb(): number {
  try {
    const m = readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+)\s*kB/m)
    if (m) return Math.round(Number(m[1]) / 1024)
  } catch {
    /* not Linux */
  }
  return Math.round(os.freemem() / 1024 / 1024)
}

/** The disk under the home folder: where sessions, caches and worktrees live. */
function readDisk(): { diskTotalMb: number; diskFreeMb: number } | Record<string, never> {
  try {
    const s = statfsSync(os.homedir())
    const mb = (blocks: number) => Math.round((blocks * s.bsize) / 1024 / 1024)
    // bavail, not bfree: what this user can write, without root's reserve.
    return s.blocks > 0 ? { diskTotalMb: mb(s.blocks), diskFreeMb: mb(s.bavail) } : {}
  } catch {
    return {}
  }
}

/** Swap, from /proc/meminfo. A machine with none reports a total of 0. */
function readSwap(): { swapTotalMb: number; swapFreeMb: number } | Record<string, never> {
  try {
    const text = readFileSync('/proc/meminfo', 'utf8')
    const kb = (key: string) => text.match(new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, 'm'))?.[1]
    const total = kb('SwapTotal')
    const free = kb('SwapFree')
    if (total === undefined || free === undefined) return {}
    return { swapTotalMb: Math.round(Number(total) / 1024), swapFreeMb: Math.round(Number(free) / 1024) }
  } catch {
    return {}
  }
}

/** One command's first line of output, or null when it is not there or does not answer. */
function ask(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 4_000 }, (error, stdout, stderr) => {
      if (error) return resolve(null)
      resolve((String(stdout) || String(stderr)).split('\n')[0]?.trim() ?? '')
    })
  })
}

/** Ollama's models; nothing at all when its server does not answer. */
function localModels(): Promise<{ models?: string[] }> {
  return new Promise((resolve) => {
    execFile('ollama', ['list'], { timeout: 4_000 }, (error, stdout) =>
      resolve(error ? {} : { models: ollamaModels(String(stdout)) }),
    )
  })
}

const trackSwapGrowth = swapGrowthTracker()
let software: MachineSoftware | null = null

/**
 * Which of the tools a job can need are installed here (lib/machines/software).
 * Looked up at most every half hour and kept in between: software does not
 * change between heartbeats, and eight processes a heartbeat would be waste.
 */
async function readSoftware(now: number): Promise<MachineSoftware> {
  if (software && now - software.readAt < SOFTWARE_REREAD_MS) return software
  const tools: MachineSoftware['tools'] = []
  for (const probe of SOFTWARE_PROBES) {
    let answer: string | null = null
    for (const [command, ...args] of probe.commands) {
      answer = await ask(command, args)
      if (answer !== null) break
    }
    const kept = (probe.homeDirs ?? []).some((dir) => existsSync(path.join(os.homedir(), dir)))
    tools.push({
      id: probe.id,
      installed: answer !== null || kept,
      version: answer !== null ? versionIn(answer) : null,
      ...(probe.id === 'ollama' && answer !== null ? await localModels() : {}),
    })
  }
  software = { readAt: now, tools }
  return software
}

export async function readMachineInfo(): Promise<MachineInfo | null> {
  try {
    if (gpus === null) gpus = await readGpus()
    const load = os.loadavg()[0]
    const work = readWorkQueue()
    const containers = await containerCounts()
    const healCheck = lastHealCheck()
    return {
      hostname: os.hostname(),
      platform: process.platform,
      cpus: os.cpus().length,
      load1: process.platform === 'win32' ? null : Math.round(load * 100) / 100,
      memTotalMb: Math.round(os.totalmem() / 1024 / 1024),
      memAvailableMb: availableMb(),
      gpus,
      runnerLimits: {
        ...laneLimits(),
        minAvailableMb: laneMemoryLimits().minAvailableBytes / 1024 ** 2,
        maxSwapPercent: laneMemoryLimits().maxSwapUsed * 100,
        boxMemoryMb: boxMemoryCapBytes(process.env, readMachineMemory()) / 1024 ** 2,
        agentDetectSeconds: agentDetectTtlMs() / 1000,
        providerProbeSeconds: providerProbeIntervalMs() / 1000,
        injectPickupSeconds: injectPickupMs() / 1000,
      },
      ...readDisk(),
      ...readSwap(),
      productSwap: trackSwapGrowth(readProductSwap(undefined, (unit) => {
        try {
          const pid = execFileSync('systemctl', ['show', '-p', 'MainPID', '--value', unit], {
            timeout: 2000,
            encoding: 'utf8',
          }).trim()
          return pid && pid !== '0' ? pid : null
        } catch {
          return null
        }
      }), Date.now()),
      // Sessions this runner stopped itself in the last day, and why.
      worktrees: await keptWorktrees(),
      stopped: stoppedLanes(),
      ...(restartWaitingOn() ? { restartWaiting: restartWaitingOn()! } : {}),
      ended: endedSessions().filter((e) => !isHealCheckTab(e.tab)),
      ...(healCheck ? { healCheck } : {}),
      warned: warnedLanes(),
      lastCleanup: lastCleanupRecord(),
      ...(await newSessionHold()),
      ...memoryRemedy(),
      ...(containers ? { containers } : {}),
      software: await readSoftware(Date.now()),
      // Every AI tool session here, Loki's or not (lib/agents/session-census).
      sessions: await readSessionCensus(Date.now()),
      ...(work ? { work } : {}),
    }
  } catch {
    return null
  }
}
