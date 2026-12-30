/**
 * This machine's own id (PRD compute-continuity R914).
 *
 * At pairing the server issues the id and a per-machine key, after the person
 * says yes. Both are kept under ~/.loki. An older install that has not paired
 * again still mints a local id: that id names the machine and proves nothing.
 * Host actions send the key.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/
const KEY = /^mk_[0-9a-f]{64}$/
let cached: string | null = null
let cachedKey: string | null | undefined

const idFile = () => join(homedir(), '.loki', 'machine-id')
const keyFile = () => join(homedir(), '.loki', 'machine-key')

export function machineId(file = idFile()): string {
  if (cached && file === idFile()) return cached
  try {
    const kept = readFileSync(file, 'utf8').trim().toLowerCase()
    if (ID.test(kept)) {
      if (file === idFile()) cached = kept
      return kept
    }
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
  if (file === idFile()) cached = minted
  return minted
}

/** The pairing key, or null when this install has not been issued one. */
export function machineKey(file = keyFile()): string | null {
  if (cachedKey !== undefined && file === keyFile()) return cachedKey
  try {
    const kept = readFileSync(file, 'utf8').trim()
    const key = KEY.test(kept) ? kept : null
    if (file === keyFile()) cachedKey = key
    return key
  } catch {
    // Do not cache a missing key: pairing can write it while this process runs.
    return null
  }
}

/** Keep the id and key the server issued at pairing. */
export function rememberPairedIdentity(id: string, key: string): void {
  if (!ID.test(id) || !KEY.test(key)) return
  mkdirSync(dirname(idFile()), { recursive: true, mode: 0o700 })
  writeFileSync(idFile(), `${id}\n`, { mode: 0o600 })
  writeFileSync(keyFile(), `${key}\n`, { mode: 0o600 })
  cached = id
  cachedKey = key
}

/** Headers a paired machine sends. The key is omitted until pairing issued one. */
export function machineHeaders(): Record<string, string> {
  const key = machineKey()
  return {
    'X-Loki-Machine': machineId(),
    ...(key ? { 'X-Loki-Machine-Key': key } : {}),
  }
}

/** For tests: forget the id read in this process. */
export function forgetMachineId(): void {
  cached = null
  cachedKey = undefined
}
