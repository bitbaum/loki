/**
 * What a day wasted (PRD compute-continuity R957): the habit behind many runs
 * is said once, with its cost and one press; honest work is left alone.
 */
import assert from "node:assert/strict";
import { ALL_PROJECTS, wasteOfTheDay, type DayProject } from "@/lib/waste/day";
import { readDay } from "@/lib/waste/day-github";
import { pressWords, wasteMeta, type CheckRun } from "@/lib/waste/model";

const now = Date.parse("2026-12-28T06:25:00Z");
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
let id = 0;
/** A finished check that started `ago` hours ago and took `min` minutes. */
const run = (ago: number, min: number, over: Partial<CheckRun> = {}): CheckRun => {
  id++;
  return {
    id,
    workflowId: 7,
    workflow: "CI",
    event: "pull_request",
    status: "completed",
    conclusion: "success",
    branch: "fix/login",
    headRepo: 1,
    tree: `tree-${id}`,
    createdAt: at(ago),
    startedAt: at(ago),
    endedAt: at(ago - min / 60),
    title: "Fix the login",
    onPull: true,
    ...over,
  };
};
const project = (key: string, runs: CheckRun[], timed: CheckRun[] = []): DayProject => ({
  id: `id-${key}`,
  key,
  runs,
  timed,
});
const stopped = { conclusion: "cancelled" };
const failed = { conclusion: "failure" };

// Unfinished work tested at full length and stopped by the next push.
const busy = project("shop", [run(5, 40, stopped), run(4, 35, stopped), run(3, 20)]);
const [halfway, ...rest] = wasteOfTheDay([busy]);
assert.equal(rest.length, 0);
assert.match(halfway!.title, /^shop lost 1 h 15 min of checking in a day: 2 checks/);
// A quarter of an hour is not worth a line; a failed check did its job; a stopped release is no draft.
assert.deepEqual(wasteOfTheDay([project("shop", [run(5, 15, stopped)])]), []);
assert.deepEqual(wasteOfTheDay([project("shop", [run(5, 300, failed)])]), []);
assert.deepEqual(wasteOfTheDay([project("shop", [run(5, 90, { ...stopped, event: "push" })])]), []);

// One automatic update, tested again and again in many projects.
const bump = { branch: "fleet/updates" };
const keys = ["a", "b", "c", "d", "e"];
const updated = keys.map((k) =>
  project(k, [run(20, 15, bump), run(12, 15, bump), run(2, 15, bump)]),
);
const same = wasteOfTheDay([...updated, project("fleet", [])]);
assert.equal(same.length, 1);
assert.match(same[0]!.title, /in 5 projects: 15 checks in a day, 2 h 30 min of them/);
assert.equal(same[0]!.source, ALL_PROJECTS);
assert.equal(same[0]!.projectKey, "fleet", "sent to the project that makes the update");
// Without that project: to one of those it reaches. Once a night, or in few projects: fine.
assert.ok(keys.includes(wasteOfTheDay(updated)[0]!.projectKey!));
assert.deepEqual(wasteOfTheDay(keys.map((k) => project(k, [run(5, 60, bump)]))), []);
assert.deepEqual(wasteOfTheDay(updated.slice(0, 4)), []);
// The same files checked by several workflows is one version, not several.
const once = keys.map((k) =>
  project(k, [run(5, 60, { ...bump, tree: "t" }), run(5, 60, { ...bump, tree: "t" })]),
);
assert.deepEqual(wasteOfTheDay(once), []);

// A timer that fails every time, for days.
const timer = { event: "schedule", branch: "main", workflow: "Sign-in check", workflowId: 9 };
const red = [run(100, 4, timer), ...[74, 50, 26, 2].map((h) => run(h, 4, { ...timer, ...failed }))];
const [always] = wasteOfTheDay([project("shop", [], red)]);
assert.match(always!.title, /“Sign-in check” in shop .* failed 4 times in a row since 2026-12-25/);
assert.match(wasteOfTheDay([project("shop", [], red.slice(1))])[0]!.title, /at least 4 times/);
// Works again, failed only twice, or three times in one bad night: nothing to say.
assert.deepEqual(wasteOfTheDay([project("shop", [], [...red, run(1, 4, timer)])]), []);
assert.deepEqual(wasteOfTheDay([project("shop", [], red.slice(0, 3))]), []);
const night = [3, 2, 1].map((h) => run(h, 4, { ...timer, ...failed }));
assert.deepEqual(wasteOfTheDay([project("shop", [], night)]), []);

// At most three, the most expensive first; each one sentence with a cost and a press.
const many = [1, 2, 3, 4].map((n) => project(`p${n}`, [run(20, 60 * n, stopped)]));
const top = wasteOfTheDay(many);
assert.deepEqual(
  top.map((w) => w.projectKey),
  ["p4", "p3", "p2"],
);
for (const w of [halfway!, same[0]!, always!]) {
  assert.match(w.title, /^[^.]+\.$/);
  assert.match(w.title, /\d/);
  assert.equal(pressWords(w.act).go, "Have it fixed");
  // What is stored is what the press later reads.
  const kept = wasteMeta({ ...w, seenAt: now });
  assert.deepEqual(kept?.act, w.act);
  assert.ok(w.act.do === "have-fixed" && w.act.task.length < 4000);
}
assert.equal(
  wasteMeta({ ...halfway!, seenAt: now, act: { do: "have-fixed", project: "p" } }),
  null,
);

// Reading: the next page is asked for only when a page is full; a project that
// cannot be read is left out, and then the day is not whole.
async function reading() {
  const asked: string[] = [];
  const raw = (n: number) => ({ id: n, name: "CI", workflow_id: 7, created_at: at(1) });
  const answer = (path: string) => {
    asked.push(path);
    if (path.startsWith("o/gone")) return new Response("{}", { status: 404 });
    const first = /[?&]page=1&/.test(path);
    return Response.json({
      workflow_runs: Array.from({ length: first ? 100 : 3 }, (_, n) => raw(n + 1)),
    });
  };
  const some = [
    { id: "1", key: "big", repo: "o/big" },
    { id: "2", key: "gone", repo: "o/gone" },
  ];
  const day = await readDay(async (path) => answer(path), some, now);
  assert.equal(day.whole, false);
  assert.deepEqual(
    day.projects.map((p) => [p.key, p.runs.length, p.timed.length]),
    [["big", 103, 3]],
  );
  assert.equal(asked.filter((p) => p.startsWith("o/big")).length, 3);
  assert.equal((await readDay(async (p) => answer(p), some.slice(0, 1), now)).whole, true);
}

void reading().then(() => console.log("waste-day: ok"));
