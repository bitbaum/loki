/**
 * The builder's heavy-step lock (`~/.loki/heavy-step.lock`): one typecheck,
 * lint or full test run at a time on a box that also serves production.
 *
 * The lock is a directory (mkdir is atomic). Its `owner` file says who took
 * it — `tab=<tab> pid=<pid> at=<iso> what=<words>` — and the holder touches
 * that file while it works, so its mtime is a heartbeat. A lock whose holder
 * is gone and whose heartbeat is old is stale, and the next taker may say so
 * and take it, instead of every lane waiting on a lock nobody holds (a lane
 * killed mid-verify left one for an hour, 2026-12-05).
 *
 * scripts/heavy-step.sh writes this format; older lanes wrote free text
 * ("Heidi DHE-22 pid 2000"), which is still read.
 */
export type HeavyLockOwner = {
  tab: string | null;
  pid: number | null;
  what: string | null;
  /** When the lock was taken (ISO). */
  since: string;
  /** The holder's last sign of life (ISO). */
  heartbeatAt: string;
};

/** No heartbeat for this long, and no live holder: the lock is stale. */
export const HEAVY_LOCK_STALE_MS = 10 * 60_000;

export function parseHeavyLockOwner(
  text: string,
  times: { since: Date; heartbeatAt: Date },
): HeavyLockOwner {
  const field = (name: string) => new RegExp(`(?:^|\\s)${name}=(\\S+)`).exec(text)?.[1] ?? null;
  const freePid = /\bpid\s+(\d+)/.exec(text)?.[1] ?? null;
  const pid = Number(field("pid") ?? freePid);
  const at = field("at");
  const what = /(?:^|\s)what=(.+)$/m.exec(text)?.[1]?.trim() ?? null;
  // Free text: the first word is who ("Heidi DHE-22 pid 2000").
  const freeTab = /=/.test(text) ? null : (text.trim().split(/\s+/)[0] ?? null);
  return {
    tab: field("tab") ?? (freeTab || null),
    pid: Number.isInteger(pid) && pid > 0 ? pid : null,
    what: what ? what.slice(0, 120) : null,
    since: (at && Number.isFinite(Date.parse(at)) ? new Date(at) : times.since).toISOString(),
    heartbeatAt: times.heartbeatAt.toISOString(),
  };
}

/** Stale: the holder's process is gone (when that can be known) and it has
 *  not shown life for HEAVY_LOCK_STALE_MS. Unknown liveness needs twice as long. */
export function heavyLockIsStale(
  owner: HeavyLockOwner,
  holderAlive: boolean | null,
  now = Date.now(),
): boolean {
  const quiet = now - Date.parse(owner.heartbeatAt);
  if (holderAlive === true) return false;
  return quiet > (holderAlive === false ? HEAVY_LOCK_STALE_MS : HEAVY_LOCK_STALE_MS * 2);
}

/**
 * A session waiting for the lock keeps a record beside it
 * (`~/.loki/heavy-step.waiting/<tab>.<pid>`, same fields as the owner file)
 * and touches it every 20 seconds. A record this fresh means the session is
 * waiting NOW; an older one was left by a waiter that was killed.
 */
export const HEAVY_LOCK_WAIT_FRESH_MS = 2 * 60_000;

/** The waiters that are still waiting, oldest first. Pure. */
export function freshHeavyLockWaiters(
  waiters: readonly HeavyLockOwner[],
  now = Date.now(),
): HeavyLockOwner[] {
  return waiters
    .filter((w) => now - Date.parse(w.heartbeatAt) < HEAVY_LOCK_WAIT_FRESH_MS)
    .sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
}
