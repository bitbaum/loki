// A queue state stored where an error goes is not a failure (QA on 1aa00f8e,
// 2026-12-06): the Terminal's side panel said "Failed · It never reached an
// agent — Retry, or check the runner is online" over "Dispatch failed before
// the prompt reached the agent: Loki will start this for you…".
import assert from "node:assert/strict";
import { deriveFeedbackWork, FEEDBACK_WORK_PHASE } from "../../src/lib/feedback/work-phase";
import { explainRunFailure } from "../../src/lib/feedback/failure-reason";
import { FEEDBACK_STATUS } from "../../src/lib/constants/statuses";
import { ORCH_STATE, ORCHESTRATION_OUTCOME } from "../../src/lib/orchestration/contract";
import { EXECUTION_STATUS } from "../../src/lib/execution-status";

const QUEUED =
  "Could not dispatch to qa-test-delete-me: Injection failed: Dispatch failed before the prompt reached the agent: Loki will start this for you. Your request is saved — you do not need to do anything.";
const now = Date.parse("2026-12-06T12:00:00Z");
const run = (over: Record<string, unknown>) =>
  deriveFeedbackWork(
    FEEDBACK_STATUS.DISPATCHED,
    {
      id: "r1",
      state: ORCH_STATE.ERROR,
      outcome: ORCHESTRATION_OUTCOME.UNCONFIRMED,
      startedAt: new Date(now - 60_000),
      finishedAt: null,
      deliveredAt: null,
      lastProgressAt: null,
      blocked: null,
      injectVerified: null,
      injectWarning: null,
      error: QUEUED,
      summaryDone: null,
      autoRetriedBecause: null,
      pendingUnclaimed: false,
      cloudOnline: false,
      localOnline: false,
      builderChannel: "cloud",
      ...over,
    } as Parameters<typeof deriveFeedbackWork>[1],
    now,
  );

for (const over of [
  {},
  { outcome: ORCHESTRATION_OUTCOME.ERROR },
  { outcome: null, state: ORCH_STATE.ERROR },
]) {
  const view = run(over);
  assert.equal(view.phase, FEEDBACK_WORK_PHASE.QUEUED, JSON.stringify(over));
  assert.equal(view.label, "Queued");
  assert.equal(view.detail, EXECUTION_STATUS["queued-for-loki"].line);
  assert.ok(!/never reached|dispatch|injection/i.test(view.detail ?? ""));
}

// A real failure still fails, with its own words.
const failed = run({ error: "Dispatch failed before the prompt reached the agent: tmux died" });
assert.equal(failed.phase, FEEDBACK_WORK_PHASE.FAILED);
assert.match(failed.detail ?? "", /never reached an agent/);

assert.equal(explainRunFailure(QUEUED), EXECUTION_STATUS["queued-for-loki"].line);
console.log("work-phase-queued: ok");
