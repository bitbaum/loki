/**
 * What this machine is, for the Machines page (lib/machine-info): its name,
 * cores, load, memory and GPUs. Read from the OS each heartbeat; GPUs from
 * `nvidia-smi` where it is installed and AMD's from the kernel, looked up once and kept, because a GPU
 * does not come and go between heartbeats. Never throws: a field it cannot
 * read is left out, and the page says "unknown".
 */
import os from 'os'
import { existsSync, readdirSync, readFileSync, statfsSync, statSync } from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import type { MachineGpu, MachineInfo, TopProcess } from '@/lib/machine-info'
import { readAmdCards } from './amd-graphics'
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
import { withFileLimits } from '@/lib/capacity/limits-file'
import { agentDetectTtlMs } from '@/lib/agent-registry'
import { providerProbeIntervalMs } from '@/lib/agents/provider-inventory'
import { injectPickupMs } from '@/lib/inject-pickup'
import { batteryNow, machineProfile } from './machine-profile'
import { machineStrain } from './machine-strain'
import { forgottenPrograms } from './forgotten-programs'
import { readProductSwap, swapGrowthTracker } from '@/lib/product-swap'
import { quietExec } from '@/lib/quiet-exec'

let gpus: MachineGpu[] | null = null
let zellijCache: { at: number; sessions: string[] } | null = null
const ZELLIJ_REREAD_MS = 15_000
let topProcCache: { at: number; list: TopProcess[] } | null = null

/** Top running apps / processes grouped by basename (`ps -o comm,%cpu,rss`),
 *  with zero command-line arguments so no secrets or file paths ever leak. */
async function readTopProcesses(now: number): Promise<TopProcess[] | undefined> {
  if (process.platform === 'win32' || process.env.LOKI_EXECUTOR === 'sandbox') return undefined
  if (topProcCache && now - topProcCache.at < ZELLIJ_REREAD_MS) return topProcCache.list
  const args =
    process.platform === 'darwin'
      ? ['-Ao', 'comm,%cpu,rss']
      : ['-eo', 'comm,%cpu,rss', '--no-headers', '--sort=-rss']
  const r = await quietExec('ps', args, { timeout: 2_000 })
  if (!r.ok) return topProcCache?.list
  const byName = new Map<string, { cpuPct: number; memMb: number }>()
  for (const rawLine of r.stdout.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('COMM')) continue
    const parts = line.split(/\s+/)
    if (parts.length < 3) continue
    const rssKb = Number(parts.pop())
    const cpu = Number(parts.pop())
    const rawName = parts.join(' ').split('/').pop()?.trim() ?? ''
    if (!rawName || !Number.isFinite(rssKb) || !Number.isFinite(cpu)) continue
    const memMb = rssKb / 1024
    if (memMb < 10 && cpu < 1) continue
    const prev = byName.get(rawName)
    if (prev) {
      prev.cpuPct += cpu
      prev.memMb += memMb
    } else {
      byName.set(rawName, { cpuPct: cpu, memMb })
    }
  }
  const list: TopProcess[] = [...byName.entries()]
    .map(([name, v]) => ({
      name: name.slice(0, 48),
      cpuPct: Math.round(v.cpuPct * 10) / 10,
      memMb: Math.round(v.memMb),
    }))
    .sort((a, b) => b.memMb - a.memMb || b.cpuPct - a.cpuPct)
    .slice(0, 8)
  topProcCache = { at: now, list }
  return list
}

/** Active live-attachable multiplexer sessions on this machine:
 *  - Zellij sessions (`wise-quasar`)
 *  - Tlonix transparent `abduco` sockets (`abduco:tlonix-alacritty-42`)
 *  - tmux sessions (`tmux:dev`)
 *  Cached for 15s and never runs on sealed sandboxes or Windows. */
async function readZellijSessions(now: number): Promise<string[] | undefined> {
  if (process.platform === 'win32' || process.env.LOKI_EXECUTOR === 'sandbox') return undefined
  if (zellijCache && now - zellijCache.at < ZELLIJ_REREAD_MS) return zellijCache.sessions
  const found: string[] = []
  const zj = await quietExec('bash', ['-lc', 'zellij list-sessions --no-formatting'], {
    timeout: 3_000,
  })
  if (zj.ok) {
    for (const line of zj.stdout.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.includes('(EXITED')) continue
      const name = trimmed.split(/\s+/, 1)[0] ?? ''
      if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) found.push(name)
    }
  }
  const ptyDir = path.join(
    process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'),
    'tlonix',
    'pty',
  )
  try {
    for (const entry of readdirSync(ptyDir)) {
      if (!entry.endsWith('.sock')) continue
      const name = entry.slice(0, -'.sock'.length)
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) continue
      try {
        if (statSync(path.join(ptyDir, entry)).isSocket()) found.push(`abduco:${name}`)
      } catch {
        /* socket disappeared */
      }
    }
  } catch {
    /* not Tlonix or no sockets yet */
  }
  const tm = await quietExec('bash', ['-lc', "tmux list-sessions -F '#S'"], { timeout: 2_000 })
  if (tm.ok) {
    for (const line of tm.stdout.split('\n')) {
      const name = line.trim()
      if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) found.push(`tmux:${name}`)
    }
  }
  const sessions = [...new Set(found)].slice(0, 20)
  zellijCache = { at: now, sessions }
  return sessions
}

async function readNvidiaCards(): Promise<MachineGpu[]> {
  const r = await quietExec(
    'nvidia-smi',
    ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
    { timeout: 5_000 },
  )
  if (!r.ok) return []
  return r.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name, mem] = l.split(',').map((s) => s.trim())
      const memoryMb = Number(mem)
      return { name: name ?? 'GPU', memoryMb: Number.isFinite(memoryMb) ? memoryMb : null }
    })
}

const readGpus = async (): Promise<MachineGpu[]> => [...(await readNvidiaCards()), ...readAmdCards()]

/** MemAvailable on Linux (what can be used without swapping); freemem elsewhere. */
export function availableMb(): number {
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
async function ask(command: string, args: string[]): Promise<string | null> {
  const r = await quietExec(command, args, { timeout: 4_000 })
  return r.ok ? ((r.stdout || r.stderr).split('\n')[0]?.trim() ?? '') : null
}

/** Ollama's models; nothing at all when its server does not answer. */
async function localModels(): Promise<{ models?: string[] }> {
  const r = await quietExec('ollama', ['list'], { timeout: 4_000 })
  return r.ok ? { models: ollamaModels(r.stdout) } : {}
}

/**
 * One fact of the heartbeat. One that cannot be read is left out, and the
 * others still go: a session that ended has to reach its person whatever else
 * is wrong with the machine (R137.7).
 */
async function fact<T>(name: string, read: () => T | Promise<T>): Promise<T | undefined> {
  try {
    return await read()
  } catch (e) {
    console.warn(`[machine-info] ${name}: ${e instanceof Error ? e.message : String(e)}`)
    return undefined
  }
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

export async function readMachineInfo(): Promise<MachineInfo> {
  gpus ??= (await fact('graphics cards', readGpus)) ?? null
  const env = withFileLimits()
  const now = Date.now()
  const containers = await fact('containers', containerCounts)
  const healCheck = await fact('heal check', lastHealCheck)
  const work = await fact('work queue', readWorkQueue)
  const restartWaiting = await fact('restart', restartWaitingOn)
  const profile = await fact('profile', machineProfile)
  const battery = await fact('battery', batteryNow)
  const strain = await fact('memory use', () => machineStrain(now))
  const forgotten = await fact('forgotten programs', () => forgottenPrograms(now))
  const load = os.loadavg()[0]
  return {
    hostname: os.hostname(),
    platform: process.platform,
    cpus: os.cpus().length,
    load1: process.platform === 'win32' ? null : Math.round(load * 100) / 100,
    memTotalMb: Math.round(os.totalmem() / 1024 / 1024),
    memAvailableMb: (await fact('memory', availableMb)) ?? Math.round(os.freemem() / 1024 / 1024),
    gpus: gpus ?? [],
    runnerLimits: await fact('limits', () => ({
      ...laneLimits(env),
      minAvailableMb: laneMemoryLimits(env).minAvailableBytes / 1024 ** 2,
      boxMemoryMb: boxMemoryCapBytes(env, readMachineMemory()) / 1024 ** 2,
      agentDetectSeconds: agentDetectTtlMs() / 1000,
      providerProbeSeconds: providerProbeIntervalMs() / 1000,
      injectPickupSeconds: injectPickupMs() / 1000,
    })),
    ...(profile ? { profile } : {}),
    ...(battery ? { battery } : {}),
    ...(strain ? { strain } : {}),
    ...(forgotten ? { forgotten } : {}),
    ...(await fact('disk', readDisk)),
    ...(await fact('swap', readSwap)),
    productSwap: await fact('swap per product', () =>
      trackSwapGrowth(readProductSwap(undefined, productPid), now),
    ),
    // Sessions this runner stopped itself in the last day, and why.
    worktrees: await fact('worktrees', () => keptWorktrees()),
    stopped: await fact('stopped sessions', () => stoppedLanes()),
    ...(restartWaiting ? { restartWaiting } : {}),
    ended: await fact('ended sessions', () =>
      endedSessions().filter((e) => !isHealCheckTab(e.tab)),
    ),
    ...(healCheck ? { healCheck } : {}),
    warned: await fact('memory warnings', () => warnedLanes()),
    lastCleanup: await fact('cleanup', lastCleanupRecord),
    ...(await fact('new sessions', newSessionHold)),
    ...(await fact('memory remedy', memoryRemedy)),
    ...(containers ? { containers } : {}),
    software: await fact('software', () => readSoftware(now)),
    // Every AI tool session here, Loki's or not (lib/agents/session-census).
    sessions: await fact('AI tool sessions', () => readSessionCensus(now)),
    ...(work ? { work } : {}),
    ...(await fact('zellij sessions', async () => {
      const zellijSessions = await readZellijSessions(now)
      return zellijSessions ? { zellijSessions } : {}
    })),
    ...(await fact('top processes', async () => {
      const topProcesses = await readTopProcesses(now)
      return topProcesses?.length ? { topProcesses } : {}
    })),
  }
}

function productPid(unit: string): string | null {
  try {
    const pid = execFileSync('systemctl', ['show', '-p', 'MainPID', '--value', unit], {
      timeout: 2000,
      encoding: 'utf8',
    }).trim()
    return pid && pid !== '0' ? pid : null
  } catch {
    return null
  }
}
