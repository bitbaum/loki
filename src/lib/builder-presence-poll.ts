/**
 * What the shared presence poll (hooks/use-builder-presence) does when a poll
 * fails. Pure, so the decision is tested without a browser.
 *
 * A 502/503/504, or a fetch that never reached the server, is the proxy
 * saying the app was briefly away — a deploy swapping releases, or the
 * watchdog restarting a hung process. It says nothing about the builders.
 * Before this, one such answer blanked the snapshot: every chip on /terminal,
 * Control and Loki fell back to "unknown" until the next 15s tick, and the
 * failed request was the whole story the page told.
 *
 * Now a transient failure keeps the last answer for a short grace period and
 * asks again a few seconds later. The grace is short on purpose: a read
 * failure must not invent liveness (db/queries/runner-presence), so a
 * snapshot older than PRESENCE_STALE_GRACE_MS is dropped, not kept.
 */

/** Retry a transient failure this soon, instead of waiting a whole tick. */
export const PRESENCE_RETRY_MS = 3_000;

/** How long the last good answer may stand in for a failed poll. */
export const PRESENCE_STALE_GRACE_MS = 45_000;

/**
 * Is this failure the gateway, not the answer? `status` is the HTTP status,
 * or null when the request never got one (network error, aborted).
 */
export function isTransientPresenceFailure(status: number | null): boolean {
  return status === null || status === 502 || status === 503 || status === 504;
}

/**
 * After a failed poll: keep the last good snapshot, or drop to empty?
 * Only a transient failure keeps it, and only while it is young. A 401 or a
 * 500 is a real answer about this request and empties the snapshot as before.
 */
export function keepLastPresence(status: number | null, lastGoodAt: number, now: number): boolean {
  if (!isTransientPresenceFailure(status)) return false;
  if (lastGoodAt <= 0) return false;
  return now - lastGoodAt <= PRESENCE_STALE_GRACE_MS;
}
