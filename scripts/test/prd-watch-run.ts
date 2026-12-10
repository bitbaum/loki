// The PRD watchdog acting (lib/prd-build/watch-run): what it plans and does
// for one run, over time. Pure: the run, the session and the clock are values.
// The decision underneath is scripts/test/prd-watchdog.ts.
import assert from "node:assert/strict";
import {
  markAfterResume,
  planPrdWatch,
  type PrdRunFacts,
  type PrdSessionFacts,
} from "../../src/lib/prd-build/watch-run";
import { WATCHDOG_BACKOFF_MS, WATCHDOG_IDLE_MS } from "../../src/lib/prd-build/watchdog";

const T0 = Date.parse("2026-12-10T16:00:00Z");
const MIN = 60_000;
const run = (over: Partial<PrdRunFacts> = {}): PrdRunFacts => ({
  runId: "run-1",
  mark: { slug: "loki-redesign", tab: "loki~3e3e35b2", item: "R12", step: "the machine list" },
  startedAt: T0,
  lastProgressAt: T0 + 50 * MIN,
  aiTool: "Claude Code",
  model: "fable",
  machine: "Loki Cloud",
  ...over,
});
const live: PrdSessionFacts = { live: true, waiting: false, lastOutputAt: T0 + 50 * MIN };

// Working: nothing to do.
assert.deepEqual(planPrdWatch({ run: run(), session: live, machineOn: true, now: T0 + 52 * MIN }), {
  kind: "none",
  clearPlan: false,
});

// 10 Dec: the box was stopped, the session is gone, the run is still open.
// First look: plan the resume with the decision's own one-minute wait.
const gone = T0 + 56 * MIN;
const first = planPrdWatch({ run: run(), session: null, machineOn: true, now: gone });
assert.equal(first.kind, "plan");
assert.ok(first.kind === "plan" && first.nextAt === gone + WATCHDOG_BACKOFF_MS[0]);
assert.match(
  first.kind === "plan" ? first.text : "",
  /R12: .*Resuming on Claude Code · fable on Loki Cloud in 1 min \(try 1 of 3\)/,
);

// Not due yet: wait. Due: resume, naming the item, the step and what failed.
const planned = run({ mark: { ...run().mark, nextAt: gone + MIN, nextWhy: "…" } });
assert.equal(
  planPrdWatch({ run: planned, session: null, machineOn: true, now: gone + 30_000 }).kind,
  "none",
);
const due = planPrdWatch({ run: planned, session: null, machineOn: true, now: gone + 5 * MIN });
assert.equal(due.kind, "resume");
if (due.kind === "resume") {
  assert.equal(due.attempt, 1);
  assert.match(due.prompt, /resuming item R12/);
  assert.match(due.prompt, /the machine list/);
  assert.match(due.prompt, /exited without writing its handoff/);
  assert.match(due.prompt, /do not start the item again/);
}

// The mark after a resume counts the try and clears the plan.
const after = markAfterResume(planned.mark, gone + 5 * MIN);
assert.deepEqual(after.resumes, [gone + 5 * MIN]);
assert.equal(after.nextAt, null);

// It came back and works: a leftover plan is cleared.
assert.deepEqual(
  planPrdWatch({
    run: planned,
    session: { ...live, lastOutputAt: gone + 4 * MIN },
    machineOn: true,
    now: gone + 5 * MIN,
  }),
  { kind: "none", clearPlan: true },
);

// Quiet for ten minutes while not asking anything: idle, planned for a resume.
const quiet = planPrdWatch({
  run: run(),
  session: live,
  machineOn: true,
  now: T0 + 50 * MIN + WATCHDOG_IDLE_MS,
});
assert.equal(quiet.kind, "plan");
// Quiet because it asks the person something: not a stall.
assert.equal(
  planPrdWatch({
    run: run(),
    session: { ...live, waiting: true },
    machineOn: true,
    now: T0 + 90 * MIN,
  }).kind,
  "none",
);

// Three tries used inside six hours: pause, tell the owner once, look again later.
const spent = run({ mark: { ...run().mark, resumes: [gone, gone + 10 * MIN, gone + 30 * MIN] } });
const paused = planPrdWatch({ run: spent, session: null, machineOn: true, now: gone + 60 * MIN });
assert.equal(paused.kind, "pause");
if (paused.kind === "pause") {
  assert.equal(paused.tellOwner, true);
  assert.match(paused.message, /R12 is paused/);
  assert.ok(paused.nextAt > gone + 60 * MIN, "it says when it looks again by itself");
  // Told, and the time has not come: nothing, and no second message.
  const told = run({
    mark: { ...spent.mark, toldOwnerAt: gone + 60 * MIN, nextAt: paused.nextAt },
  });
  assert.deepEqual(
    planPrdWatch({ run: told, session: null, machineOn: true, now: gone + 65 * MIN }),
    {
      kind: "none",
      clearPlan: false,
    },
  );
  // Six hours on, the tries count again: it plans a resume by itself.
  const later = planPrdWatch({
    run: told,
    session: null,
    machineOn: true,
    now: gone + 7 * 60 * MIN,
  });
  assert.equal(later.kind, "plan");
}

// The machine is gone: no resume where it was. With no other machine offered, pause and say so.
const crashed = planPrdWatch({ run: run(), session: null, machineOn: false, now: gone });
assert.equal(crashed.kind, "pause");

console.log("prd-watch-run: ok");
