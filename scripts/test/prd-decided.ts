/**
 * Decisions reach the plan, and changes name their plan item: which decisions
 * still wait, the words a new item starts with, the daily line, a built item
 * closed by its pull request, and the check on a pull request.
 */
import assert from "node:assert/strict";
import {
  DECISION_WORDS_MAX,
  decisionKey,
  decisionLine,
  decisionTitle,
  decisionWords,
  mayRaiseDecisions,
  openDecisions,
} from "@/lib/prd/decided";
import { layItemChanges, type KeptChange } from "@/lib/prd/item-layer";
import type { PrdItem } from "@/lib/prd/parse";
import { namedIds, withLateLinks } from "@/lib/prd/load";
import { statusOf, type PrdEvidence } from "@/lib/prd/status";
import { withBuiltIn } from "@/lib/prd/revise-item";
import type { WorkEntry } from "@/lib/work-handoff";
import { planItemVerdict } from "../ci/names-plan-item";

const id = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`;
const note = (n: number, over: Partial<WorkEntry> = {}): WorkEntry => ({
  id: id(n),
  project: "shop",
  speaker: "Claude",
  target: "Everyone",
  kind: "decision",
  text: `Decision ${n}. More words.`,
  at: `2026-12-26T0${n}:00:00.000Z`,
  ...over,
});

// Waiting: decisions only, not yet answered, not filed under an item.
const open = openDecisions(
  [note(1), note(2, { kind: "update" }), note(3, { item: "R4" }), note(4), note(5)],
  new Set([decisionKey(id(4))]),
);
assert.deepEqual(
  open.map((d) => d.title),
  ["Decision 5", "Decision 1"],
);
assert.match(open[0]!.key, /^[0-9a-z]{1,40}$/, "the answers route takes this key");

assert.equal(decisionTitle("## **One sign-in.** Everywhere."), "One sign-in");
assert.ok(decisionTitle("x".repeat(500)).length <= 160);
const words = decisionWords(open[0]!);
assert.ok(words.startsWith("Decision 5. More words.") && words.includes("**Decided:** 26 Dec"));
assert.ok(decisionWords({ text: "y".repeat(9000), at: note(1).at }).length <= DECISION_WORDS_MAX);

assert.equal(decisionLine([{ project: "shop", decisions: [] }]), null);
const line = decisionLine([
  { project: "shop", decisions: open },
  { project: "blog", decisions: [] },
])!;
assert.equal(line.title, "2 decisions are not in a plan yet");
assert.ok(line.description.includes("shop: 2") && !line.description.includes("blog"));
assert.equal(
  mayRaiseDecisions([{ dismissedAt: new Date(Date.parse(line.newest) + 1) }], line.newest),
  false,
);
assert.equal(
  mayRaiseDecisions([{ dismissedAt: new Date(Date.parse(line.newest) - 1) }], line.newest),
  true,
);
assert.equal(mayRaiseDecisions([{ dismissedAt: null }], line.newest), true);

// "Already built, in #7": the item carries the link, and the merge counts.
const item = {
  id: "R1",
  alsoKnownAs: [],
  phase: "0",
  title: "T",
  body: "Must be so.",
} as unknown as PrdItem;
const kept: KeptChange = {
  itemId: "R1",
  kind: "reword",
  comment: "c",
  title: "T",
  body: withBuiltIn(item.body, 7),
  place: null,
  createdAt: new Date(),
};
assert.deepEqual(layItemChanges([item], [kept])[0]!.linked, [7]);
assert.equal(withBuiltIn(kept.body, 7), kept.body, "said once");
assert.equal(layItemChanges([{ ...item, linked: [3] }], [kept])[0]!.linked?.length, 1);

// The link was laid on the page after the merges were read: it is still found.
const commit = (n: number, title: string, items?: string[]) => ({
  sha: `sha${n}`,
  title: `${title} (#${n})`,
  ...(items ? { items } : {}),
  date: "2026-12-26T00:00:00Z",
  url: null,
});
const commits = [commit(7, "feat: unnamed work"), commit(8, "[R5] more", ["shop R6"])];
const evidence: PrdEvidence = {
  pullRequests: [],
  sessions: [],
  walks: {},
  tests: {},
  isLive: () => true,
  batchBranch: "main",
  defaultBranch: "main",
};
const history = { commits } as unknown as Parameters<typeof withLateLinks>[0]["history"];
const linkedItem = layItemChanges([item], [kept]);
assert.equal(statusOf(linkedItem[0]!, evidence).status, "not-started");
assert.equal(
  statusOf(linkedItem[0]!, withLateLinks({ evidence, history }, linkedItem)).status,
  "built",
);
assert.deepEqual(namedIds(commits), ["R5", "R6"]);

// A pull request names its item where a squash merge keeps it.
const ok = (c: Parameters<typeof planItemVerdict>[0]) => planItemVerdict(c).ok;
assert.equal(ok({ commits: ["feat: a\n\nPRD: R12"] }), true);
assert.equal(ok({ commits: ["[R12] feat: a"] }), true);
assert.equal(ok({ commits: ["feat: a\n\nPRD: compute-continuity R941"] }), true);
assert.equal(ok({ commits: ["feat: a", "fix: b"], title: "[R12] a" }), true);
assert.equal(ok({ commits: ["feat: a"], title: "[R12] a" }), false, "GitHub drops this title");
assert.equal(ok({ commits: ["feat: a"], body: "PRD: R12" }), false, "the page never reads it");
assert.equal(ok({ commits: ["feat: a"], body: "x\nPRD: none, a typo on the login page" }), true);
assert.equal(ok({ commits: ["feat: a\n\nPRD: none"] }), false, "none needs its why");
assert.equal(ok({ commits: ["chore: bump"], branch: "fleet/internal-currency" }), true);
assert.equal(ok({ commits: ["feat: a"] }), false);

console.log("prd-decided: ok");
