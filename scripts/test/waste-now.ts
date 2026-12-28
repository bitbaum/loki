/**
 * Waste seen while it happens (PRD compute-continuity R950, R951): what is
 * raised, what is left alone, and that nothing is raised without a press.
 */
import assert from "node:assert/strict";
import { toCheckRuns } from "@/lib/waste/github";
import {
  fullMachine,
  planWasteAlerts,
  pressWords,
  wasteIsNow,
  wasteMeta,
  wastedChecks,
  type CheckRun,
  type Waste,
} from "@/lib/waste/model";

const now = Date.parse("2026-12-24T12:00:00Z");
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const run = (id: number, startedMin: number, over: Partial<CheckRun> = {}): CheckRun => ({
  id,
  workflowId: 7,
  workflow: "CI",
  event: "pull_request",
  status: "in_progress",
  conclusion: null,
  branch: "fix/login",
  headRepo: 1,
  tree: `tree-${id}`,
  createdAt: ago(startedMin),
  startedAt: ago(startedMin),
  endedAt: null,
  title: "Fix the login",
  onPull: true,
  ...over,
});
const passed = { status: "completed", conclusion: "success" };
const project = { id: "p1", key: "corner-shop" };
const look = (...runs: CheckRun[]) => wastedChecks({ project, runs, defaultBranch: "main", now });

// The same check twice for one change: the older one is the waste, with the time so far.
const twice = look(run(1, 9), run(2, 4));
assert.equal(twice.length, 1);
assert.deepEqual(twice[0]!.act, { do: "stop-check", projectId: "p1", runId: 1 });
assert.match(twice[0]!.title, /runs twice for “Fix the login”.* 4 min /);
// A push and its pull request start the same check at once: the first of the two.
assert.equal(look(run(1, 3, { event: "push" }), run(2, 3)).length, 1);
// Raised within a minute, but not in the seconds a workflow needs to replace its own run.
assert.equal(look(run(1, 9), run(2, 0.5)).length, 0);
assert.equal(look(run(1, 9), run(2, 0.8)).length, 1);

// Left alone: another check, another branch, a fork's branch, a newer run that failed or was skipped.
assert.equal(look(run(1, 9), run(2, 4, { workflowId: 8 })).length, 0);
assert.equal(look(run(1, 9), run(2, 4, { branch: "other" })).length, 0);
assert.equal(look(run(1, 9), run(2, 4, { headRepo: 2 })).length, 0);
for (const conclusion of ["failure", "skipped", "cancelled"])
  assert.equal(look(run(1, 9), run(2, 4, { status: "completed", conclusion })).length, 0);
// Never anything that may be a release: the main copy, a deploy, a branch no pull request checks.
const push = { event: "push", onPull: false };
assert.equal(look(run(1, 9, { ...push, branch: "main" }), run(2, 4, { branch: "main" })).length, 0);
assert.equal(look(run(1, 9, { workflow: "Deploy" }), run(2, 4, { workflow: "Deploy" })).length, 0);
assert.equal(look(run(1, 9, push), run(2, 4, push)).length, 0);
assert.equal(look(run(1, 9, { event: "workflow_dispatch" }), run(2, 4)).length, 0);

// The same files again after a pass, on a branch where nothing waits for the result.
const again = look(
  run(1, 40, { ...push, ...passed, tree: "t" }),
  run(2, 3, { ...push, tree: "t" }),
);
assert.equal(again.length, 1);
assert.match(again[0]!.title, /already passed on exactly the same files: 3 min so far/);
// Other files, or an open pull request that waits for the result: not raised.
assert.equal(look(run(1, 40, { ...push, ...passed }), run(2, 3, push)).length, 0);
assert.equal(look(run(1, 40, { ...passed, tree: "t" }), run(2, 3, { tree: "t" })).length, 0);

// A computer at full load with work behind it that Loki Cloud could take.
const waiting = [
  { id: "c1", askedAt: ago(12) },
  { id: "c2", askedAt: ago(2) },
];
const busy = { name: "atelier", load1: 13, cores: 8 };
const full = fullMachine({ machine: busy, waiting, now })!;
assert.equal(full.title, "atelier is at full load and 2 starts wait behind it: 12 min so far.");
assert.deepEqual(full.act, { do: "move-starts", commandIds: ["c1", "c2"] });
// Nowhere to move it, not at full load, load not reported, or only just asked: nothing to say.
assert.equal(fullMachine({ machine: busy, waiting: [], now }), null);
assert.equal(fullMachine({ machine: { ...busy, load1: 5 }, waiting, now }), null);
assert.equal(fullMachine({ machine: { ...busy, load1: null }, waiting, now }), null);
assert.equal(fullMachine({ machine: busy, waiting: [{ id: "c", askedAt: ago(0.5) }], now }), null);
const off = fullMachine({ machine: { ...busy, on: false, load1: null }, waiting, now })!;
assert.equal(off.title, "atelier is off and 2 starts wait for it: 12 min so far.");
assert.deepEqual(off.act, full.act);

// R951: every one says how much so far, in one sentence, and has a press.
for (const w of [...twice, ...again, full]) {
  assert.match(w.title, /\d+ min/);
  assert.match(w.title, /^[^.]+\.$/);
  assert.ok(pressWords(w.act).go);
}

// Raised once, reworded while it goes on, closed when it ends, never back after "Leave it".
const row = (w: Waste, dismissed = false) => ({
  id: `alert-${w.key}`,
  dismissed,
  metadata: { key: w.key, source: w.source, projectKey: w.projectKey, act: w.act, seenAt: now },
});
const w = twice[0]!;
const all = new Set([w.source]);
assert.deepEqual(planWasteAlerts({ found: [w], before: [], read: all }).raise, [w]);
const open = planWasteAlerts({ found: [w], before: [row(w)], read: all });
assert.deepEqual([open.raise.length, open.reword.length, open.close.length], [0, 1, 0]);
assert.deepEqual(planWasteAlerts({ found: [], before: [row(w)], read: all }).close, [row(w).id]);
// GitHub did not answer: that is not "it ended".
assert.deepEqual(planWasteAlerts({ found: [], before: [row(w)], read: new Set() }).close, []);
const left = planWasteAlerts({ found: [w], before: [row(w, true)], read: all });
assert.deepEqual([left.raise.length, left.reword.length], [0, 0]);

// An alert nobody confirmed for ten minutes is not shown, and a malformed one has no press.
assert.equal(wasteIsNow(row(w).metadata, now + 60_000), true);
assert.equal(wasteIsNow(row(w).metadata, now + 11 * 60_000), false);
assert.equal(wasteMeta({ ...row(w).metadata, act: { do: "stop-check", projectId: "p1" } }), null);
assert.equal(wasteMeta(null), null);

// GitHub's own answer, as it is read.
const [read] = toCheckRuns({
  workflow_runs: [
    {
      id: 5,
      name: "CI",
      workflow_id: 7,
      event: "push",
      status: "in_progress",
      conclusion: null,
      head_branch: "x",
      head_repository: { id: 1 },
      head_commit: { tree_id: "abc", message: "First line\nmore" },
      created_at: ago(2),
      run_started_at: ago(1),
      pull_requests: [],
    },
    { id: "not a run" },
  ],
});
assert.equal(read!.tree, "abc");
assert.equal(read!.title, "First line");
assert.equal(read!.onPull, false);
assert.deepEqual(toCheckRuns({ message: "Not Found" }), []);

console.log("waste-now: ok");
