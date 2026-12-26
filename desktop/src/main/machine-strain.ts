/**
 * Takes the readings of lib/machines/strain on this computer and keeps them in
 * ~/.loki/strain.json, by the hour. Linux only so far: elsewhere there is no
 * reading, and the page says it is not known.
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
  return groupPrograms(
    readdirSync('/proc')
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
      }),
  )
}

let hours: StrainHour[] | null = null
let last: { at: number; strain: Strain | undefined } | null = null

function kept(): StrainHour[] {
  try {
    return sanitizeHours(JSON.parse(text(file()) ?? '[]'))
  } catch {
    return []
  }
}

export function machineStrain(now = Date.now()): Strain | undefined {
  if (process.platform !== 'linux') return undefined
  if (last && now >= last.at && now - last.at < STRAIN_EVERY_MS) return last.strain
  const memory = text('/proc/meminfo')
  if (!memory) return undefined
  const using = programs()
  const waiting = text('/proc/pressure/memory')?.match(/^some .*avg300=([\d.]+)/m)?.[1]
  hours = addReading(hours ?? kept(), {
    at: now,
    totalMb: kb(memory, 'MemTotal') / 1024,
    availableMb: kb(memory, 'MemAvailable') / 1024,
    swapUsedMb: (kb(memory, 'SwapTotal') - kb(memory, 'SwapFree')) / 1024,
    waiting: waiting === undefined ? null : Number(waiting),
    programs: using,
  })
  last = { at: now, strain: summarise(hours, using) }
  try {
    mkdirSync(path.dirname(file()), { recursive: true })
    // Written beside and moved over: a computer that goes off halfway keeps its two weeks.
    writeFileSync(`${file()}.new`, JSON.stringify(hours))
    renameSync(`${file()}.new`, file())
  } catch (e) {
    console.warn(`[machine-strain] could not keep it: ${(e as Error).message}`)
  }
  return last.strain
}
