/**
 * What the runner can see of a session beyond "its PTY exists": how many
 * processes it started that still run (a test run, a build), and whether it
 * holds the builder's heavy-step lock. Reported per pane in the heartbeat, so
 * a session that looks silent but is running a ten-minute verify reads as
 * busy, and one that holds the lock with nothing running reads as stale.
 *
 * Reads /proc only. Inside a sealed sandbox the host sees none of it, and the
 * facts are simply absent (unknown, never "0").
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { parseHeavyLockOwner, type HeavyLockOwner } from '@/lib/heavy-lock'

/** pid → parent pid, for every process the host shows. */
export function readParentPids(procRoot = '/proc'): Map<number, number> {
  const parents = new Map<number, number>()
  let entries: string[] = []
  try {
    entries = fs.readdirSync(procRoot)
  } catch {
    return parents
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const stat = fs.readFileSync(path.join(procRoot, entry, 'stat'), 'utf8')
      // "pid (comm) state ppid …" — comm may hold spaces and parentheses.
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      const ppid = Number(rest[1])
      if (Number.isFinite(ppid)) parents.set(Number(entry), ppid)
    } catch {
      // gone mid-scan
    }
  }
  return parents
}

/** Every process started (directly or not) by `pid`. Pure. */
export function descendantsOf(pid: number, parents: ReadonlyMap<number, number>): number[] {
  const out: number[] = []
  for (const [child] of parents) {
    let cur = parents.get(child)
    for (let hops = 0; cur && cur > 1 && hops < 64; hops++) {
      if (cur === pid) {
        out.push(child)
        break
      }
      cur = parents.get(cur)
    }
  }
  return out
}

export const heavyLockDir = (home = os.homedir()) => path.join(home, '.loki', 'heavy-step.lock')

/** Who holds the heavy-step lock now, or null when it is free. */
export function readHeavyLock(home = os.homedir()): HeavyLockOwner | null {
  const dir = heavyLockDir(home)
  try {
    const since = fs.statSync(dir).mtime
    let text = ''
    let beat = since
    try {
      text = fs.readFileSync(path.join(dir, 'owner'), 'utf8')
      beat = fs.statSync(path.join(dir, 'owner')).mtime
    } catch {
      // a lock taken by a bare mkdir has no owner record
    }
    return parseHeavyLockOwner(text, { since, heartbeatAt: beat })
  } catch {
    return null
  }
}

/** The liveness facts for one session, given its agent's pid (0 = unseen). */
export function sessionLiveness(
  tab: string,
  pid: number,
  parents: ReadonlyMap<number, number>,
  lock: HeavyLockOwner | null,
): { children?: number; heavyLockSince?: string } {
  const out: { children?: number; heavyLockSince?: string } = {}
  const kids = pid > 0 ? descendantsOf(pid, parents) : null
  if (kids) out.children = kids.length
  if (lock) {
    const mine =
      (lock.tab && lock.tab.toLowerCase() === tab.toLowerCase()) ||
      (lock.pid !== null && kids !== null && (lock.pid === pid || kids.includes(lock.pid)))
    if (mine) out.heavyLockSince = lock.since
  }
  return out
}
