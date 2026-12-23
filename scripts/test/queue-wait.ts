/**
 * A run that has not started says why, where it stands, and when that is late
 * (R140.5); stopping it does what its stage needs. 20 to 23 Dec 2026: runs sat
 * "queued, no computer has started it" with no reason and no way out.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { placeInLine, queueWait, START_LATE_MS, type QueueFacts } from "../../src/lib/queue-wait";
import { stopStep } from "../../src/lib/stop-run";
import { deriveRunTab } from "../../src/lib/run-tab";
import { DISPATCH_PRIORITY, priorityRank, statedPriority } from "../../src/lib/dispatch-priority";
import { LANE_HOLD_REASONS } from "../../src/lib/execution-status";

const now = Date.parse("2026-12-23T12:00:00Z");
const MIN = 60_000;
const waiting: QueueFacts = {
  now,
  createdAt: now - 2 * MIN,
  claimedAt: null,
  executedAt: null,
  delivered: false,
  connected: true,
  laneOpen: false,
  position: 1,
};

// ── the runner's reason, as a code ──────────────────────────────────────────
const held = (reason: string) =>
  queueWait({
    ...waiting,
    heldFor: "builder-full",
    heldLane: { reason, detail: "2 of 2 working" },
  });
assert.equal(held("working-full")?.code, "lanes_full");
assert.equal(held("live-full")?.code, "lanes_full");
assert.equal(held("swap-full")?.code, "swap_high");
assert.equal(held("low-memory")?.code, "mem_low");
assert.equal(held("stuck")?.code, "closing");
for (const reason of LANE_HOLD_REASONS) assert.ok(held(reason)?.line, `${reason} has words`);
assert.match(held("working-full")!.line, /2 of 2 working/, "the runner's own numbers");
assert.equal(queueWait({ ...waiting, connected: false })?.code, "offline");
assert.equal(queueWait(waiting)?.code, "not_picked_up");
assert.equal(
  queueWait({ ...waiting, claimedAt: now, laneOpen: true, waitsForHeavyLock: true })?.code,
  "heavy_lock",
);

// ── late is an error, by five minutes, with the reason still in it ──────────
assert.equal(START_LATE_MS, 5 * MIN);
const late = queueWait({ ...waiting, createdAt: now - 5 * MIN })!;
assert.equal(late.late, true);
assert.match(late.line, /^Not started after 5 min\. The computer is connected/);
assert.equal(queueWait({ ...waiting, createdAt: now - 5 * MIN + 1 })!.late, false);
// A turn behind the project's own work is a queue working, not a fault.
const behind = queueWait({ ...waiting, createdAt: now - 40 * MIN, behind: "Behind “Fix”." })!;
assert.equal(behind.late, false);
assert.equal(behind.line, "Behind “Fix”.");

// f9ec2ec9: claimed, and no lane ever opened.
const taken = { ...waiting, claimedAt: now - 6 * MIN };
const noLane = queueWait(taken)!;
assert.equal(noLane.code, "no_lane");
assert.equal(noLane.late, true);
assert.match(noLane.line, /6 min ago and no session opened/);
assert.equal(queueWait({ ...taken, laneOpen: null })!.code, "no_lane", "still claimed: it is late");
assert.equal(queueWait({ ...taken, claimedAt: now - MIN })!.code, "starting");
// Acknowledged, but the builder's report has no such session.
assert.equal(queueWait({ ...taken, executedAt: now - 6 * MIN })!.code, "no_lane");
assert.equal(queueWait({ ...taken, executedAt: now - 6 * MIN, laneOpen: null }), null, "unknown");
assert.equal(queueWait({ ...taken, laneOpen: true }), null, "open: nothing is waited for");
assert.equal(queueWait({ ...taken, delivered: true }), null, "delivered: nothing is waited for");

assert.deepEqual([null, 0, 1, 2, 3, 4, 11, 12, 13, 21, 22].map(placeInLine), [
  null,
  null,
  "Next in line",
  "2nd in line",
  "3rd in line",
  "4th in line",
  "11th in line",
  "12th in line",
  "13th in line",
  "21st in line",
  "22nd in line",
]);

// ── stopping, at each stage ─────────────────────────────────────────────────
const RUN = "f9ec2ec9-1111-4222-8333-444455556666";
const lane = deriveRunTab("shop", RUN);
const run = {
  starting: false,
  delivered: false,
  projectKey: "shop",
  sessionTab: null,
  sessionOpen: null,
};
assert.deepEqual(stopStep(run), { kind: "close-run" }, "never started");
assert.deepEqual(stopStep({ ...run, delivered: true, sessionTab: lane }), {
  kind: "end-session",
  tab: lane,
});
assert.deepEqual(stopStep({ ...run, starting: true, sessionTab: lane }), {
  kind: "end-session",
  tab: lane,
});
assert.deepEqual(
  stopStep({ ...run, delivered: true, sessionOpen: true }),
  { kind: "stop-turn", tab: "shop" },
  "the project's shared session keeps its conversation",
);
assert.deepEqual(stopStep({ ...run, starting: true, sessionOpen: false }), {
  kind: "end-session",
  tab: "shop",
});

// ── who goes first ──────────────────────────────────────────────────────────
const { HOTFIX, PERSON, SESSION, AUTOMATED } = DISPATCH_PRIORITY;
assert.deepEqual(
  [AUTOMATED, SESSION, HOTFIX, PERSON].sort((a, b) => priorityRank(a) - priorityRank(b)),
  [HOTFIX, PERSON, SESSION, AUTOMATED],
);
assert.equal(priorityRank(undefined), priorityRank(AUTOMATED));
// The box's own incident dispatch asks to be announced, like a person's; its
// first words are what tells it apart, so they are pinned to the script here.
const script = fs.readFileSync("scripts/hetzner/install-host-alerts.sh", "utf8");
const words = /^prompt="(.+)$/m.exec(script)?.[1];
assert.ok(words, "the incident script still writes its prompt");
assert.equal(statedPriority({ prompt: words }), AUTOMATED);
assert.equal(statedPriority({ prompt: words, priority: HOTFIX }), HOTFIX, "a stated rank wins");
assert.equal(statedPriority({ prompt: "Fix the incident page" }), null);

console.log("queue-wait ok");
