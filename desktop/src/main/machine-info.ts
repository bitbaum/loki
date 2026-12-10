/**
 * What this machine is, for the Machines page (lib/machine-info): its name,
 * cores, load, memory and GPUs. Read from the OS each heartbeat; GPUs from
 * `nvidia-smi` where it is installed, looked up once and kept, because a GPU
 * does not come and go between heartbeats. Never throws: a field it cannot
 * read is left out, and the page says "unknown".
 */
import os from 'os'
import { readFileSync } from 'fs'
import { execFile } from 'child_process'
import type { MachineGpu, MachineInfo } from '@/lib/machine-info'
import { stoppedLanes } from './box-watch'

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

export async function readMachineInfo(): Promise<MachineInfo | null> {
  try {
    if (gpus === null) gpus = await readGpus()
    const load = os.loadavg()[0]
    return {
      hostname: os.hostname(),
      platform: process.platform,
      cpus: os.cpus().length,
      load1: process.platform === 'win32' ? null : Math.round(load * 100) / 100,
      memTotalMb: Math.round(os.totalmem() / 1024 / 1024),
      memAvailableMb: availableMb(),
      gpus,
      // Sessions this runner stopped itself in the last day, and why.
      stopped: stoppedLanes(),
    }
  } catch {
    return null
  }
}
