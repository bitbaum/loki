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
import { sanitizeRunKey } from '@/lib/run-branches'
import { freshHeavyLockWaiters, heavyLockIsStale, parseHeavyLockOwner, type HeavyLockOwner } from '@/lib/heavy-lock'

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

/**
 * Who holds the heavy-step lock now, or null when it is free. A lock whose
 * holder stopped touching it is nobody's: a session killed mid-verify left
 * one behind, and its idle lane counted as working (and could not be closed)
 * for as long as the folder stayed. The holder's pid is not asked: it is a
 * number inside a sealed box, and on the host it names some other process.
 */
export function readHeavyLock(home = os.homedir(), now = Date.now()): HeavyLockOwner | null {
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
    const owner = parseHeavyLockOwner(text, { since, heartbeatAt: beat })
    return heavyLockIsStale(owner, null, now) ? null : owner
  } catch {
    return null
  }
}

export const heavyLockWaitingDir = (home = os.homedir()) => path.join(home, '.loki', 'heavy-step.waiting')

/**
 * The sessions waiting for the heavy-step lock now (scripts/heavy-step.sh
 * keeps one record each and touches it while it waits). Records left by a
 * waiter that was killed are older than the freshness window and not listed.
 * A file works where a process list does not: the host sees no process of a
 * sealed session, but it sees the file the session wrote.
 */
export function readHeavyLockWaiters(home = os.homedir(), now = Date.now()): HeavyLockOwner[] {
  const dir = heavyLockWaitingDir(home)
  let names: string[] = []
  try {
    names = fs.readdirSync(dir)
  } catch {
    return []
  }
  const waiters: HeavyLockOwner[] = []
  for (const name of names) {
    try {
      const file = path.join(dir, name)
      const beat = fs.statSync(file).mtime
      const owner = parseHeavyLockOwner(fs.readFileSync(file, 'utf8'), { since: beat, heartbeatAt: beat })
      // A record without its own fields still names its tab: "<tab>.<pid>".
      waiters.push(owner.tab ? owner : { ...owner, tab: name.replace(/\.\d+$/, '') || null })
    } catch {
      // gone mid-scan: it got the lock
    }
  }
  return freshHeavyLockWaiters(waiters, now)
}

/** The liveness facts for one session, given its agent's pid (0 = unseen). */
export function sessionLiveness(
  tab: string,
  pid: number,
  parents: ReadonlyMap<number, number>,
  lock: HeavyLockOwner | null,
  waiters: readonly HeavyLockOwner[] = [],
): { children?: number; heavyLockSince?: string; heavyLockWaitSince?: string } {
  const out: { children?: number; heavyLockSince?: string; heavyLockWaitSince?: string } = {}
  const kids = pid > 0 ? descendantsOf(pid, parents) : null
  if (kids) out.children = kids.length
  // heavy-step.sh names a session by its work folder when nothing tells it
  // the tab, and the folder is the tab made safe for a path ("loki-f12a2a6c"
  // for "loki~f12a2a6c"): both spellings are the same session.
  const mine = (o: HeavyLockOwner) =>
    Boolean(o.tab && sanitizeRunKey(o.tab) === sanitizeRunKey(tab)) ||
    (o.pid !== null && kids !== null && (o.pid === pid || kids.includes(o.pid)))
  if (lock && mine(lock)) out.heavyLockSince = lock.since
  const waiting = waiters.find(mine)
  if (waiting && !out.heavyLockSince) out.heavyLockWaitSince = waiting.since
  return out
}
