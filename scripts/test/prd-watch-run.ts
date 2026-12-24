// The PRD watchdog acting (lib/prd-build/watch-run): what it plans and does
// for one run, over time. Pure: the run, the session and the clock are values.
// The decision underneath is scripts/test/prd-watchdog.ts.
import assert from "node:assert/strict";
import {
  ASK_AGAIN_MS,
  markAfterResume,
  planPrdWatch,
  type PrdRunFacts,
  type PrdSessionFacts,
} from "../../src/lib/prd-build/watch-run";
import { WATCHDOG_BACKOFF_MS, WATCHDOG_IDLE_MS } from "../../src/lib/prd-build/watchdog";
import { choicesFromStatus } from "../../src/lib/prd-build/choices";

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
assert.equal(after.askedAt, null);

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
  "asks",
);
// It is noted when first seen, said once more after an hour, and then not again.
{
  const at = T0 + 90 * MIN;
  const look = (mark: Partial<PrdRunFacts["mark"]>, now: number) =>
    planPrdWatch({
      run: run({ mark: { ...run().mark, ...mark } }),
      session: { ...live, waiting: true },
      machineOn: true,
      now,
    });
  const first = look({}, at);
  assert.equal(first.kind === "asks" && first.first, true);
  assert.equal(look({ askedAt: at }, at + ASK_AGAIN_MS - MIN).kind, "none");
  const again = look({ askedAt: at }, at + ASK_AGAIN_MS);
  assert.equal(again.kind === "asks" && again.first, false);
  assert.match(again.kind === "asks" ? again.text : "", /R12 still waits for your answer/);
  assert.equal(
    look({ askedAt: at, askedAgainAt: at + ASK_AGAIN_MS }, at + 30 * 60 * MIN).kind,
    "none",
  );
}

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

// What it may continue on (lib/prd-build/choices, R12.3): read from the
// status model. A tool reported out is not resumed on; another signed-in
// tool is named, and nothing is moved by itself.
{
  const tool = (id: string, name: string, over: Record<string, unknown> = {}) => ({
    id,
    name,
    state: "ready" as const,
    usage: { state: "unknown" as const },
    ...over,
  });
  const machine = (channel: string, name: string, tools: unknown[], takesWork = true) =>
    ({ channel, name, on: true, takesWork, aiTools: tools }) as never;
  const current = { aiTool: "claude", channel: "cloud" };

  // Nothing reported: nothing refused, nothing offered.
  assert.deepEqual(choicesFromStatus(null, current), {
    currentUsable: true,
    currentWhy: null,
    alternatives: [],
  });
  // Healthy: the tool it ran on is usable; the other signed-in tool is listed.
  const healthy = choicesFromStatus(
    {
      machines: [
        machine("cloud", "bitbaum", [
          tool("claude", "Claude Code"),
          tool("codex", "Codex", { state: "signed-out" }),
        ]),
        machine("local", "g-latitudee7470", [tool("codex", "Codex")]),
      ],
    },
    current,
  );
  assert.equal(healthy.currentUsable, true);
  assert.deepEqual(
    healthy.alternatives.map((a) => [a.aiTool, a.machine, a.usable]),
    [["Codex", "g-latitudee7470", true]], // a signed-out tool is not somewhere work could go
  );
  // The tool it ran on is out: said, with why.
  const out = choicesFromStatus(
    {
      machines: [
        machine("cloud", "bitbaum", [
          tool("claude", "Claude Code", { usage: { state: "out", note: "hit a limit" } }),
        ]),
        machine("local", "g-latitudee7470", [tool("codex", "Codex")], false),
      ],
    },
    current,
  );
  assert.equal(out.currentUsable, false);
  assert.equal(out.currentWhy, "Claude Code is out for now");
  // A tool on a machine that is not taking work is listed, and not usable.
  assert.deepEqual(
    out.alternatives.map((a) => [a.aiTool, a.usable]),
    [["Codex", false]],
  );

  // In the plan: out with nothing else usable is a pause, not another try on the same tool.
  const stalled = planPrdWatch({
    run: run(),
    session: null,
    machineOn: true,
    choices: out,
    now: T0 + 60 * MIN,
  });
  assert.equal(stalled.kind, "pause", "it does not resume on a tool that is out");

  // Out, and another tool could: the pause names both, and nothing is moved.
  const couldMove = planPrdWatch({
    run: run(),
    session: null,
    machineOn: true,
    choices: {
      currentUsable: false,
      currentWhy: "Claude Code is out for now",
      alternatives: [
        {
          aiTool: "Codex",
          model: null,
          effort: null,
          machine: "g-latitudee7470",
          usable: true,
          usableAt: null,
        },
      ],
    },
    now: T0 + 60 * MIN,
  });
  assert.equal(couldMove.kind, "pause");
  if (couldMove.kind === "pause") {
    assert.match(
      couldMove.message,
      /^R12 is paused: Claude Code on Loki Cloud cannot continue it \(Claude Code is out for now\)\. Codex on g-latitudee7470 is signed in and could\./,
    );
    assert.match(couldMove.message, /does not move a PRD's work to another AI tool by itself yet/);
    assert.equal(couldMove.tellOwner, true);
    assert.equal(couldMove.nextAt, T0 + 90 * MIN);
  }
  // With the choices saying it is usable, the plan is the same as before them.
  assert.deepEqual(
    planPrdWatch({
      run: run(),
      session: null,
      machineOn: true,
      choices: healthy,
      now: T0 + 60 * MIN,
    }),
    planPrdWatch({ run: run(), session: null, machineOn: true, now: T0 + 60 * MIN }),
  );
}
console.log("prd-watch-run: ok");
