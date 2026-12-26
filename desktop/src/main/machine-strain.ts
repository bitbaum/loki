/**
 * Takes the readings of lib/machines/strain on this computer and keeps them in
 * ~/.loki/strain.json, by the hour. On Linux from /proc; macOS and Windows are
 * asked with their own commands, at most every five minutes.
 */
import { mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  STRAIN_EVERY_MS,
  addReading,
  groupPrograms,
  programName,
  sanitizeHours,
  summarise,
  type ProgramUse,
  type Strain,
  type StrainHour,
} from '@/lib/machines/strain'
import {
  WINDOWS_MEMORY_QUERY,
  macMemory,
  windowsMemory,
  type MemoryLook,
} from '@/lib/machines/strain-systems'
import { quietExec } from '@/lib/quiet-exec'

const file = () => path.join(os.homedir(), '.loki', 'strain.json')

function text(p: string): string | null {
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return null
  }
}

const kb = (from: string, key: string) =>
  Number(from.match(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm'))?.[1] ?? 0)

/**
 * What each program holds alone, in memory and moved out to swap. Memory that
 * several processes share is left out: counting it once for each would make a
 * browser look twice its size.
 */
function programs(): ProgramUse[] {
  return readdirSync('/proc')
      .filter((n) => /^\d+$/.test(n))
      .flatMap((pid) => {
        const status = text(`/proc/${pid}/status`)
        const comm = status?.match(/^Name:\s+(.+)$/m)?.[1]
        if (!status || !comm) return []
        const mb = (kb(status, 'RssAnon') + kb(status, 'VmSwap')) / 1024
        let exe: string | null = null
        try {
          exe = readlinkSync(`/proc/${pid}/exe`)
        } catch {
          /* somebody else's program */
        }
        const name = mb >= 1 ? programName(comm, exe) : null
        return name ? [{ name, mb }] : []
      })
}

function linuxMemory(): MemoryLook | null {
  const memory = text('/proc/meminfo')
  if (!memory) return null
  const waiting = text('/proc/pressure/memory')?.match(/^some .*avg300=([\d.]+)/m)?.[1]
  return {
    totalMb: kb(memory, 'MemTotal') / 1024,
    availableMb: kb(memory, 'MemAvailable') / 1024,
    swapUsedMb: (kb(memory, 'SwapTotal') - kb(memory, 'SwapFree')) / 1024,
    waiting: waiting === undefined ? null : Number(waiting),
    programs: programs(),
  }
}

async function output(command: string, args: string[], timeout = 4_000): Promise<string | null> {
  const r = await quietExec(command, args, { timeout })
  return r.ok ? r.stdout : null
}

async function look(): Promise<MemoryLook | null> {
  if (process.platform === 'linux') return linuxMemory()
  if (process.platform === 'darwin') {
    const [vmStat, swap, ps] = await Promise.all([
      output('vm_stat', []),
      output('sysctl', ['-n', 'vm.swapusage']),
      output('ps', ['-axo', 'rss=,comm=']),
    ])
    return macMemory({ totalMb: os.totalmem() / 1024 / 1024, vmStat, swap, ps })
  }
  if (process.platform !== 'win32') return null
  const args = ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_MEMORY_QUERY]
  return windowsMemory(await output('powershell.exe', args, 20_000))
}

let ticks: { idle: number; all: number } | null = null

/** How busy the processor was since the last call, in percent. */
function busySince(): number | null {
  const was = ticks
  ticks = os.cpus().reduce(
    (sum, { times }) => ({
      idle: sum.idle + times.idle,
      all: sum.all + times.user + times.nice + times.sys + times.idle + times.irq,
    }),
    { idle: 0, all: 0 },
  )
  const all = was ? ticks.all - was.all : 0
  if (!was || all <= 0) return null
  return Math.min(100, Math.max(0, 100 * (1 - (ticks.idle - was.idle) / all)))
}

let hours: StrainHour[] | null = null
let strain: Strain | undefined
let lookedAt: number | null = null
let looking: Promise<void> | null = null

function kept(): StrainHour[] {
  try {
    return sanitizeHours(JSON.parse(text(file()) ?? '[]'))
  } catch {
    return []
  }
}

function keep(list: StrainHour[]): void {
  try {
    mkdirSync(path.dirname(file()), { recursive: true })
    // Written beside and moved over: a computer that goes off halfway keeps its two weeks.
    writeFileSync(`${file()}.new`, JSON.stringify(list))
    renameSync(`${file()}.new`, file())
  } catch (e) {
    console.warn(`[machine-strain] could not keep it: ${(e as Error).message}`)
  }
}

async function take(at: number): Promise<void> {
  const seen = await look()
  if (!seen) return
  const using = groupPrograms(seen.programs)
  hours = addReading(hours ?? kept(), { ...seen, at, busy: busySince(), programs: using })
  strain = summarise(hours, using)
  keep(hours)
}

/** Windows can take seconds to answer: the heartbeat goes with what was known before. */
const WAIT_MS = 2_000

export async function machineStrain(now = Date.now()): Promise<Strain | undefined> {
  const due = lookedAt === null || now < lookedAt || now - lookedAt >= STRAIN_EVERY_MS
  if (due && !looking) {
    lookedAt = now
    looking = take(now)
      .catch((e: unknown) => console.warn(`[machine-strain] ${(e as Error).message}`))
      .finally(() => {
        looking = null
      })
  }
  if (looking)
    await Promise.race([looking, new Promise((done) => setTimeout(done, WAIT_MS).unref())])
  return strain
}
