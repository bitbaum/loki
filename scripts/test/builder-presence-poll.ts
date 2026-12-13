/**
 * The shared presence poll rides out a gateway blip instead of blanking.
 * Watch mode on /terminal, 2026-12-06: GET /api/builder/presence → 502 while
 * the app was briefly away; one such answer emptied every presence chip.
 * Run: npx tsx scripts/test/builder-presence-poll.ts
 */
import { readFileSync } from "fs";
import {
  PRESENCE_RETRY_MS,
  PRESENCE_STALE_GRACE_MS,
  isTransientPresenceFailure,
  keepLastPresence,
} from "@/lib/builder-presence-poll";

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

// Gateway answers and dropped connections are transient; real answers are not.
for (const s of [502, 503, 504, null]) {
  check(isTransientPresenceFailure(s), `${s} should be transient`);
}
for (const s of [400, 401, 403, 404, 500]) {
  check(!isTransientPresenceFailure(s), `${s} should not be transient`);
}

const now = 1_000_000;

// A 502 right after a good poll keeps the last answer.
check(keepLastPresence(502, now - 15_000, now), "502 after a fresh poll keeps the snapshot");
check(keepLastPresence(null, now - 15_000, now), "network error after a fresh poll keeps it");

// But never forever: a snapshot past the grace is dropped, not passed off as live.
check(
  !keepLastPresence(502, now - PRESENCE_STALE_GRACE_MS - 1, now),
  "a stale snapshot is not kept past the grace",
);
// Nothing good yet: nothing to keep.
check(!keepLastPresence(502, 0, now), "no good poll yet keeps nothing");
// A real error answer empties the snapshot as before.
check(!keepLastPresence(401, now - 1_000, now), "401 empties the snapshot");
check(!keepLastPresence(500, now - 1_000, now), "500 empties the snapshot");

// The grace covers a couple of missed 15s ticks and no more; the retry comes
// well before the next tick.
check(PRESENCE_STALE_GRACE_MS <= 60_000, "grace stays short");
check(PRESENCE_RETRY_MS < 15_000, "retry comes before the next tick");

// The hook uses this decision, and retries once rather than looping.
const hook = readFileSync("src/hooks/use-builder-presence.ts", "utf8");
check(hook.includes("keepLastPresence("), "hook keeps the last snapshot through keepLastPresence");
check(hook.includes("!isRetry) scheduleRetry()"), "a failed retry does not schedule another");
check(hook.includes("clearTimeout(retryTimer)"), "the last reader leaving cancels the retry");

console.log("builder-presence-poll: ok");
