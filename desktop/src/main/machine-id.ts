/**
 * This machine's own id (PRD compute-continuity R914).
 *
 * Minted once, kept in ~/.loki/machine-id and sent with every heartbeat, so
 * two computers on one account are two machines to Loki and not one row that
 * each overwrites. Random, with nothing of the machine in it: it names this
 * runner's home folder and proves nothing. A disk that cannot be written to
 * gives an id that lasts until the runner restarts, which is still better
 * than none.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/
let cached: string | null = null

export function machineId(file = join(homedir(), '.loki', 'machine-id')): string {
  if (cached) return cached
  try {
    const kept = readFileSync(file, 'utf8').trim().toLowerCase()
    if (ID.test(kept)) return (cached = kept)
  } catch {
    // Not minted yet.
  }
  const minted = randomUUID()
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${minted}\n`, { mode: 0o600 })
  } catch {
    // Kept in memory for this run.
  }
  return (cached = minted)
}

/** For tests: forget the id read in this process. */
export function forgetMachineId(): void {
  cached = null
}
