/**
 * Nothing is abandoned silently (PRD compute-continuity R941): what nobody
 * touched for 14 days is listed oldest first, and leaves the open list only by
 * a decision or by being touched again.
 */
import assert from "node:assert/strict";
import {
  CONTINUE_PROMPT_MAX,
  continueBranchPrompt,
  leftBehind,
  type BranchTip,
  type Decision,
} from "@/lib/left-behind/model";
import { leftLine, mayRaiseLeft } from "@/lib/left-behind/alert";
import { readBranchTips } from "@/lib/left-behind/read";
import { itemIdsOf } from "@/lib/prd/status";

const now = new Date("2026-12-16T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const tip = (name: string, days: number | null, title = `work on ${name}`): BranchTip => ({
  name,
  sha: `sha-${name}`,
  at: days === null ? null : ago(days),
  title,
});
const ids = (b: BranchTip) => itemIdsOf({ title: b.title, branch: b.name });
const list = (over: Partial<Parameters<typeof leftBehind>[0]> = {}) =>
  leftBehind({
    branches: [
      tip("fresh", 3),
      tip("old", 20),
      tip("oldest", 76, "[R7] the oldest thing"),
      tip("edge", 14),
      tip("almost", 13),
      tip("no-time", null),
      tip("squashed", 30, "feat: shelves"),
    ],
    mergedTitles: ["feat: shelves (#12)", "fix: other (#13)"],
    pieces: [
      { pathId: "shop/add-shelf", title: "Add a shelf", at: ago(15), changes: 2 },
      { pathId: "shop/new", title: "New", at: ago(1), changes: 1 },
    ],
    decisions: [],
    itemIdsOf: ids,
    now,
    ...over,
  });

const all = list();
// Oldest first; 14 days is in, 13 is not; a branch with no time is never called old.
assert.deepEqual(
  all.open.map((t) => t.ref),
  ["oldest", "squashed", "old", "shop/add-shelf", "edge"],
);
assert.equal(all.open[0]!.days, 76);
assert.deepEqual(all.open[0]!.items, ["R7"]);
// A squash merge leaves only its first line: said as a hint, and the branch still waits for a decision.
assert.equal(all.open.find((t) => t.ref === "squashed")!.maybeMerged, true);
assert.equal(all.open.find((t) => t.ref === "old")!.maybeMerged, false);
assert.equal(all.days, 14);

// Parked with a reason and dropped leave the open list and stay readable.
const decisions: Decision[] = [
  {
    kind: "branch",
    ref: "old",
    mark: "sha-old",
    decision: "parked",
    reason: "after the release",
    decidedAt: ago(1),
  },
  {
    kind: "branch",
    ref: "oldest",
    mark: "sha-oldest",
    decision: "dropped",
    reason: null,
    decidedAt: ago(1),
  },
];
const decided = list({ decisions });
assert.deepEqual(
  decided.open.map((t) => t.ref),
  ["squashed", "shop/add-shelf", "edge"],
);
assert.equal(decided.parked[0]!.reason, "after the release");
assert.equal(decided.dropped[0]!.ref, "oldest");

// Work resumed on the parked branch and stopped again: its tip is new, so it is asked about again.
const resumed = list({
  decisions,
  branches: [{ ...tip("old", 16), sha: "sha-old-2" }],
  pieces: [],
});
assert.deepEqual(
  resumed.open.map((t) => t.ref),
  ["old"],
);
assert.equal(resumed.parked.length, 0);

// A plan nobody started is one line however many items it has; a plan with
// nothing left to start, or changed lately, is none. Dropped, it stays away
// until its file changes again.
const plan = { slug: "shop", title: "The shop", at: ago(20), items: ["R1", "R2", "R3"] };
const plans = [plan, { ...plan, slug: "done", items: [] }, { ...plan, slug: "new", at: ago(2) }];
const withPlans = list({ branches: [], pieces: [], plans });
assert.deepEqual(
  withPlans.open.map((t) => [t.kind, t.ref, t.items.length]),
  [["plan", "shop", 3]],
);
const dropPlan: Decision = {
  kind: "plan",
  ref: "shop",
  mark: plan.at,
  decision: "dropped",
  reason: null,
  decidedAt: ago(1),
};
const only = { branches: [], pieces: [], decisions: [dropPlan] };
assert.equal(list({ ...only, plans }).open.length, 0);
assert.equal(list({ ...only, plans: [{ ...plan, at: ago(15) }] }).open.length, 1);

// The Inbox gets one line for all projects, naming the oldest; none for nothing.
const line = leftLine([
  { project: "Corner Shop", title: "Shelves", days: 76 },
  { project: "Bakery", title: "Opening hours", days: 20 },
])!;
assert.equal(line.title, "Nobody has touched 2 things on 2 projects for 14 days or more");
assert.match(line.description, /Corner Shop.*Shelves.*76 days/);
assert.equal(leftLine([]), null);
// Put away is respected for two weeks; an open line is refreshed, not doubled.
const at = (days: number) => new Date(now.getTime() - days * 86_400_000);
assert.equal(mayRaiseLeft([{ dismissedAt: at(3) }], now.getTime()), false);
assert.equal(mayRaiseLeft([{ dismissedAt: at(15) }], now.getTime()), true);
assert.equal(mayRaiseLeft([{ dismissedAt: null }], now.getTime()), true);

// The agent is told to check the main branch first, and never to delete.
const prompt = continueBranchPrompt(all.open[0]!);
assert.ok(prompt.includes("oldest") && prompt.includes("76 days") && prompt.includes("R7"));
assert.ok(/Do not delete the branch/.test(prompt));
assert.ok(prompt.length <= CONTINUE_PROMPT_MAX);

async function mirror() {
  const page = [
    { name: "main", commit: { id: "m", message: "x", timestamp: ago(0) } },
    { name: "kept", protected: true, commit: { id: "k", message: "x", timestamp: ago(40) } },
    { name: "feat/a", commit: { id: "a1", message: "first line\n\nbody", timestamp: ago(40) } },
  ];
  const fetcher = (async (input: RequestInfo | URL) =>
    String(input).includes("page=1")
      ? new Response(JSON.stringify(page), { status: 200 })
      : new Response("[]", { status: 200 })) as typeof fetch;
  // The default branch and a protected branch are never "left behind".
  assert.deepEqual(await readBranchTips("corner/shop", ["main"], fetcher), [
    { name: "feat/a", sha: "a1", at: ago(40), title: "first line" },
  ]);
  // A mirror that does not answer is "could not be read", never "nothing is left".
  const down = (async () => new Response("no", { status: 502 })) as typeof fetch;
  assert.equal(await readBranchTips("corner/shop", ["main"], down), null);
}

void mirror().then(() => console.log("left-behind: ok"));
