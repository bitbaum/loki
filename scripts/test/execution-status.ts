/**
 * The one status model: every stored wording of a refusal is classified, a
 * live session is never "queued", and operator notices are not a person's.
 * Run: npx tsx scripts/test/execution-status.ts
 */
import assert from "node:assert/strict";
import {
  EXECUTION_STATUS,
  classifyExecutionFailure,
  executionFailureLikes,
  executionLineFor,
  isQueuedForLoki,
  noticeAudience,
  sessionStateOf,
} from "@/lib/execution-status";

// ── every wording a run was refused with is the same queue state ────────────
const current = `Dispatch failed before the prompt reached the agent: ${EXECUTION_STATUS["queued-for-loki"].line}`;
const older =
  "Dispatch failed before the prompt reached the agent: No runner is connected for this account. Open Fleet Runner on your connected computer, then dispatch again.";
const olderPrivate =
  "Cloud runner access is private for this account. Connect Fleet Runner on a computer you control to run agent work.";
assert.equal(classifyExecutionFailure(current), "queued-for-loki");
assert.equal(classifyExecutionFailure(older), "queued-for-loki", "the pre-5-Dec wording");
assert.equal(classifyExecutionFailure(olderPrivate), "cloud-builder-private");
assert.ok(isQueuedForLoki(older) && isQueuedForLoki(olderPrivate) && isQueuedForLoki(current));
assert.equal(
  classifyExecutionFailure(
    "5 agent sessions are already open on the cloud builder, which is as many as it runs at once. Close one you are not using, then try again.",
  ),
  "builder-full",
);
assert.equal(
  classifyExecutionFailure("The agent exited (code 1)"),
  null,
  "a real failure stays one",
);
assert.equal(classifyExecutionFailure(null), null);

// The query matches what the classifier matches: one LIKE per wording.
const likes = executionFailureLikes(["queued-for-loki", "cloud-builder-private"]);
const likeMatches = (text: string) =>
  likes.some((like) => text.includes(like.replace(/^%|%$/g, "")));
for (const text of [current, older, olderPrivate]) assert.ok(likeMatches(text), text);

// What a person reads has no operator words in it, whatever the hops added.
const chat = `Could not dispatch to my-idea: Injection failed: ${EXECUTION_STATUS["queued-for-loki"].line}`;
const line = executionLineFor(chat);
assert.equal(line, EXECUTION_STATUS["queued-for-loki"].line);
assert.doesNotMatch(line!, /dispatch|inject|runner/i);
assert.doesNotMatch(EXECUTION_STATUS["builder-full"].line, /close|runner|session/i);
assert.equal(executionLineFor("The agent exited (code 1)"), null);

// ── one state per session ───────────────────────────────────────────────────
const open = { finished: false, delivered: false };
assert.equal(sessionStateOf({ live: true, run: open }).state, "working", "live is never queued");
assert.equal(sessionStateOf({ live: false, run: open }).state, "queued");
assert.deepEqual(
  sessionStateOf({
    live: true,
    waitingReason: "permission",
    run: { finished: true, outcome: "success" },
  }),
  { state: "waiting", waitingReason: "permission" },
  "an open dialog outranks a finished run",
);
assert.equal(
  sessionStateOf({ live: true, waitingReason: "ci" }).state,
  "working",
  "CI is not the person",
);
assert.equal(sessionStateOf({ live: true }).state, "idle");
assert.equal(
  sessionStateOf({ live: true, run: { finished: true, outcome: "success" } }).state,
  "done",
);
assert.equal(
  sessionStateOf({ live: false, run: { finished: true, outcome: "success" } }).state,
  "done",
);
assert.equal(
  sessionStateOf({ live: false, run: { finished: true, outcome: "error", error: older } }).state,
  "queued",
);
assert.equal(
  sessionStateOf({ live: false, run: { finished: true, outcome: "error", error: "boom" } }).state,
  "failed",
);
assert.equal(
  sessionStateOf({ live: false, run: { finished: false, delivered: true } }).state,
  "failed",
);

// ── who a notice is for ─────────────────────────────────────────────────────
assert.equal(
  noticeAudience("pre-push hook cannot pass in this sandbox; --no-verify is forbidden"),
  "operator",
);
assert.equal(noticeAudience(older), "nobody");
assert.equal(noticeAudience("The agent exited (code 1)"), "person");
assert.equal(noticeAudience(""), "person");

console.log("✓ execution-status: wordings classified, session states, notice audience");

{
  // One calm line everywhere for a person whose work waits for Loki: the chat
  // card, the thread list and the chip read the same model, and none of them
  // says dispatch, injection or runner.
  const { presentDispatchCard } =
    require("../../src/lib/dispatch-card") as typeof import("../../src/lib/dispatch-card");
  const { deriveThreadState } =
    require("../../src/lib/loki/thread-state") as typeof import("../../src/lib/loki/thread-state");
  const { deriveExecutorHonestyLabel } =
    require("../../src/lib/executor-honesty") as typeof import("../../src/lib/executor-honesty");
  const q = EXECUTION_STATUS["queued-for-loki"];
  assert.equal(classifyExecutionFailure("queued-for-loki"), "queued-for-loki");
  assert.equal(classifyExecutionFailure("builder-required"), "queued-for-loki");
  const card = presentDispatchCard({
    live: null,
    staticLabel: "Couldn't start",
    warn: false,
    failed: true,
    channel: null,
    project: "my-idea",
    projectCount: 1,
    canResend: true,
    statusCode: "queued-for-loki",
  });
  assert.equal(card.headline, q.label);
  assert.equal(card.detail, q.line);
  assert.equal(card.primary, null, "nothing to press: the person has nothing to do");
  assert.equal(card.tone, "neutral");
  const thread = deriveThreadState({
    lastRole: "assistant",
    lastKind: "dispatch",
    lastAt: new Date().toISOString(),
    lastOk: false,
    lastOutcome: null,
    lastNeedsProject: null,
    lastReadAt: null,
    lastStatus: "queued-for-loki",
  });
  assert.deepEqual(thread, { kind: "running", label: q.label });
  const chip = deriveExecutorHonestyLabel({ runnerConnected: false, lokiStartsIt: true });
  assert.equal(chip?.label, q.label);
  const words = JSON.stringify([card, thread, chip]);
  assert.doesNotMatch(words, /dispatch|inject|runner/i);
  console.log("✓ queued for Loki reads the same on the card, the thread list and the chip");
}
