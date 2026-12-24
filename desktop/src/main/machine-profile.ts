/**
 * What this machine is made of (lib/machines/profile), read from the system
 * once and kept while the runner runs: it does not change between heartbeats.
 * Only the battery's charge is read each time.
 *
 * Nothing here needs root, and nothing here asks for a serial number, an
 * address or a user name. What is read passes the same check the server makes.
 */
import os from 'node:os'
import { readFileSync, readdirSync } from 'node:fs'
import { quietExec } from '@/lib/quiet-exec'
import {
  WINDOWS_QUERY,
  linuxBatteryNow,
  linuxProfile,
  macBatteryNow,
  macProfile,
  sanitizeProfile,
  windowsProfile,
  type BatteryNow,
  type FactFiles,
  type MachineProfile,
} from '@/lib/machines/profile'

const files: FactFiles = {
  read: (path) => {
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return null
    }
  },
  list: (dir) => {
    try {
      return readdirSync(dir)
    } catch {
      return []
    }
  },
}

async function output(command: string, args: string[], timeout: number): Promise<string | null> {
  const r = await quietExec(command, args, { timeout })
  return r.ok ? r.stdout : null
}

async function read(): Promise<MachineProfile> {
  if (process.platform === 'darwin') {
    const [sysctl, version, profiler] = await Promise.all([
      output('sysctl', ['-n', 'machdep.cpu.brand_string', 'hw.physicalcpu', 'hw.memsize'], 4_000),
      output('sw_vers', ['-productVersion'], 4_000),
      output(
        'system_profiler',
        ['-json', '-detailLevel', 'mini', 'SPHardwareDataType', 'SPDisplaysDataType', 'SPPowerDataType'],
        20_000,
      ),
    ])
    return macProfile({ sysctl, version, kernel: os.release(), profiler })
  }
  if (process.platform === 'win32') {
    const json = await output(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_QUERY],
      20_000,
    )
    return json ? windowsProfile(json, os.release()) : {}
  }
  return linuxProfile(files, await output('lspci', ['-mm'], 4_000))
}

/** A Mac takes seconds to describe itself: the heartbeat goes without it, once. */
const WAIT_MS = 3_000
let reading: Promise<MachineProfile | undefined> | null = null

export function machineProfile(): Promise<MachineProfile | undefined> {
  reading ??= read().then(sanitizeProfile)
  return Promise.race([
    reading,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), WAIT_MS).unref()),
  ])
}

/** Windows would need a PowerShell for every reading: left out there. */
export async function batteryNow(): Promise<BatteryNow | undefined> {
  if (process.platform === 'darwin') {
    return macBatteryNow((await output('pmset', ['-g', 'batt'], 2_000)) ?? '')
  }
  return process.platform === 'linux' ? linuxBatteryNow(files) : undefined
}
