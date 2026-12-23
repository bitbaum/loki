/**
 * Runner timing contract — SSOT for the web ↔ Loki Desktop heartbeat cadence.
 *
 * Pre-2026-06-06 these numbers lived three places that had to agree but
 * weren't enforced to: `pusher.ts` sent a heartbeat every 5 minutes,
 * `ControlPanel.tsx` flagged "offline" at >90s since last push, and the
 * `pusher.ts` source comment explicitly admitted "the 90s threshold is too
 * aggressive for this cadence." Real bug: between heartbeats, /control
 * briefly read "Runner offline" even when Loki Desktop was happily running
 * — there was a 4½-minute window each cycle where the UI lied.
 *
 * The fix is one file owning all three numbers, with the threshold expressed
 * as a multiple of the cadence so they can't drift apart. Imported by both
 * the web app (via @/lib/constants/runner) and the desktop main process (the
 * `@` alias is wired through electron.vite.config.ts).
 */

/**
 * How often Loki Desktop's pusher posts a heartbeat to /api/control/runtime-
 * state. Steady-state only — real state changes still push immediately via
 * `pushNow()` from the embedded watcher (worker.idle → instant push).
 *
 * 5 minutes balances "runner shows online quickly when Loki Desktop launches"
 * against "don't burn the user's bandwidth + the cloud's write quota on a
 * mostly-idle fleet". Faster than 5min adds noise; slower delays the
 * online-after-launch reveal past the user's patience window.
 */
export const RUNNER_HEARTBEAT_MS = 5 * 60_000;

/**
 * How stale a runner push can get before the web UI flips its banner to
 * "offline". Computed from the heartbeat cadence: 1.5× the interval gives
 * the runner room for one missed heartbeat (network blip, brief sleep)
 * before we declare it offline. The +30s grace is for clock skew between
 * desktop and the cloud host — without it, a perfectly healthy runner flickered
 * "offline" for a second every 5 minutes as the next push raced the
 * threshold.
 *
 * 7.5min + 30s = 7m30s. If you raise the heartbeat cadence, this auto-
 * scales — no second site to remember to update.
 */
export const RUNNER_OFFLINE_THRESHOLD_MS = Math.round(RUNNER_HEARTBEAT_MS * 1.5) + 30_000;

/**
 * Long-poll wait window the desktop poller asks /api/control/commands for.
 * The API caps any client-supplied `wait` at this value (see commands/route.ts)
 * so a misbehaving client can't pin a server request for longer than this.
 * 25s is short enough to stay under a typical 60s request timeout with margin
 * for the response handshake, long enough that 99% of the time the next
 * polling cycle starts with a real command rather than an empty drain.
 */
export const RUNNER_LONG_POLL_SECONDS = 25;
export const RUNNER_LONG_POLL_MS = RUNNER_LONG_POLL_SECONDS * 1_000;

/**
 * When the runner sends its heartbeat (desktop/src/main/pusher.ts): at once
 * when whether it takes a session changes, often while work waits for it,
 * otherwise at the heartbeat cadence above.
 */
export const RUNNER_QUEUED_PUSH_MS = 30_000;
/** How often the runner asks itself whether that answer changed. */
export const RUNNER_ADMIT_WATCH_MS = 30_000;

export function nextPushDelayMs(queuedHere: number | null): number {
  return queuedHere ? RUNNER_QUEUED_PUSH_MS : RUNNER_HEARTBEAT_MS;
}
