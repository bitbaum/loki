// The analyzer's rule (lib/analyzer/findings; PRD compute-continuity R925).
// Pure: records in, sentences and measured seconds out.
import assert from "node:assert/strict";
import { analyze, median, span } from "../../src/lib/analyzer/findings";
import type { Change, Job, Run } from "../../src/lib/analyzer/model";

const T0 = Date.parse("2026-12-15T10:00:00Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
let id = 0;
const run = (start: number, minutes: number, conclusion: string, over: Partial<Run> = {}): Run => ({
  id: ++id,
  workflow: "CI",
  sha: "s" + id,
  conclusion,
  startedAt: at(start),
  endedAt: at(start + minutes),
  attempt: 1,
  url: "https://example.test/run/" + id,
  ...over,
});
const job = (name: string, conclusion: string, failedStep?: string): Job => ({
  name,
  conclusion,
  queuedAt: at(0),
  startedAt: at(0),
  endedAt: at(4),
  steps: [
    { name: "Install", seconds: 60, failed: false },
    { name: failedStep ?? "Test", seconds: 180, failed: Boolean(failedStep) },
  ],
});
const change = (number: number, over: Partial<Change> = {}): Change => ({
  number,
  title: "change " + number,
  url: "https://example.test/pull/" + number,
  openedAt: at(0),
  mergedAt: at(20),
  closedAt: at(20),
  before: [run(0, 5, "success")],
  after: [],
  ...over,
});
const meta = { repo: "o/r", isPrivate: false, from: at(-1000), to: at(1000) };
const find = (cs: Change[], which: string) =>
  analyze(cs, meta).findings.find((f) => f.id === which);

// ── The small tools ─────────────────────────────────────────────────────────
assert.equal(span(45), "45 s");
assert.equal(span(95), "1 min 35 s");
assert.equal(span(600), "10 min");
assert.equal(span(7500), "2 h 5 min");
assert.equal(median([]), null, "no values is no median, never zero");
assert.equal(median([3, 1, 2]), 2);
assert.equal(median([4, 2]), 3);

// ── A quiet week says nothing is wrong ──────────────────────────────────────
{
  const r = analyze([change(1), change(2)], meta);
  assert.deepEqual(
    r.findings.map((f) => f.id),
    ["where-time-goes"],
    "clean records produce no waste finding",
  );
  assert.equal(r.numbers.thrownAwaySeconds, 0);
  assert.equal(r.numbers.runSeconds, 600);
  assert.equal(r.numbers.medianOpenToMergeSeconds, 1200);
}

// ── A step that failed only after the merge, and how long main stayed red ───
{
  const failed = run(21, 2, "failure", {
    workflow: "Deploy",
    jobs: [job("deploy", "failure", "JavaScript budget")],
  });
  const a = change(10, { after: [failed] });
  const b = change(11, {
    openedAt: at(30),
    mergedAt: at(50),
    closedAt: at(50),
    after: [run(51, 3, "success", { workflow: "Deploy" })],
  });
  const f = find([a, b], "failed-after-merge")!;
  assert.match(f.headline, /^1 of 2 merged changes failed a step after the merge\./);
  assert.match(f.detail, /"JavaScript budget" \(1 time\)/);
  assert.equal(f.lostSeconds, 34 * 60, "merged at :20, the workflow passed again at :54");
  assert.deepEqual(
    f.changes.map((c) => c.number),
    [10],
  );
  assert.equal(analyze([a, b], meta).findings[0]!.id, "failed-after-merge", "worst first");
  // With no later pass, no time is invented.
  const alone = find([a], "failed-after-merge")!;
  assert.equal(alone.lostSeconds, null);
  assert.match(alone.detail, /It has not passed again since\./);
}

// ── Runs cancelled by a newer push ──────────────────────────────────────────
{
  const c = change(20, {
    before: [run(0, 2, "cancelled"), run(2, 3, "cancelled"), run(5, 5, "success")],
  });
  const f = find([c], "superseded")!;
  assert.equal(f.lostSeconds, 300);
  assert.match(f.headline, /^2 check runs were cancelled by a newer push: 5 min of run time/);
  assert.match(f.detail, /Most on #20 \(2\)/);
  assert.equal(analyze([c], meta).numbers.thrownAwaySeconds, 300);
}

// ── One job failing in unrelated changes is named once, shards as one job ───
{
  const bad = (shard: string) =>
    run(0, 6, "failure", { jobs: [job(`unit (${shard})`, "failure", "Unit tests")] });
  const cs = [
    change(30, { before: [bad("2/3"), run(7, 5, "success")] }),
    change(31, { before: [bad("1/3"), run(7, 5, "success")] }),
    change(32, { before: [run(0, 4, "failure", { jobs: [job("lint", "failure", "ESLint")] })] }),
  ];
  const repeat = find(cs, "repeat-failure")!;
  assert.match(repeat.headline, /^The job "unit" failed in 2 different changes \(2 times\)\./);
  assert.equal(repeat.lostSeconds, 720);
  const single = find(cs, "failed-before-pass")!;
  assert.match(single.headline, /^1 check run failed before the merge: 4 min/);
  assert.deepEqual(
    single.changes.map((c) => c.number),
    [32],
    "a failure already named as a repeat is not counted again",
  );
}

// ── A change closed without merging is counted once, as abandoned ───────────
{
  const c = change(40, {
    mergedAt: null,
    before: [run(0, 3, "cancelled"), run(3, 4, "failure"), run(8, 5, "success")],
  });
  const r = analyze([c], meta);
  assert.deepEqual(
    r.findings.map((f) => f.id),
    ["closed-unmerged"],
    "its cancelled and failed runs are not also reported as superseded or failed",
  );
  assert.equal(r.findings[0]!.lostSeconds, 720);
  assert.equal(r.numbers.thrownAwaySeconds, 720);
  assert.equal(r.numbers.closedUnmerged, 1);
}

// ── Many merges in a day: a count and a cost, never a verdict ───────────────
{
  const cs = [1, 2, 3, 4].map((n) =>
    change(50 + n, { after: [run(21, 6, "success", { workflow: "Deploy" })] }),
  );
  const f = find(cs, "many-merges")!;
  assert.match(f.headline, /^4 changes were merged on 15 Dec\./);
  assert.match(f.detail, /median 6 min of run time, so that day's merges cost about 24 min/);
  assert.equal(f.lostSeconds, null, "how many should have been one is not a measurement");
  assert.equal(find(cs.slice(0, 3), "many-merges"), undefined);
}

// ── A run still going has no end, and adds no time ──────────────────────────
{
  const c = change(60, {
    mergedAt: null,
    closedAt: null,
    before: [run(0, 5, "success"), { ...run(6, 0, "success"), conclusion: null, endedAt: null }],
  });
  const r = analyze([c], meta);
  assert.equal(r.numbers.runSeconds, 300);
  assert.equal(r.numbers.stillOpen, 1);
}

// ── Where a passing check spends its time ───────────────────────────────────
{
  const jobs = [job("check", "success"), { ...job("unit (1/3)", "success"), endedAt: at(6) }];
  const f = find([change(70, { before: [run(0, 7, "success", { jobs })] })], "where-time-goes")!;
  assert.match(f.headline, /^A passing check takes a median 7 min \(1 run of "CI"\)\./);
  assert.match(
    f.detail,
    /longest job is "unit \(1\/3\)" at 6 min, .* longest step is "Test" at 3 min\./,
  );
}

console.log("analyzer-findings: ok");
