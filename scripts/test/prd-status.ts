// An item's status on the PRD page comes from evidence, never from a session
// saying so (src/lib/prd/status.ts, redesign PRD 9A).
// Run: npx tsx scripts/test/prd-status.ts
import assert from "node:assert/strict";
import { nextInQueue, orderQueue } from "@/lib/prd/queue";
import { nowEntries, staleNowEntries } from "@/lib/prd/now-block";
import type { PrdItem } from "@/lib/prd/parse";
import {
  countStatuses,
  itemIdsOf,
  matchesFilter,
  statusOf,
  verifiedCount,
  walkIsSaved,
  type PrdEvidence,
  type PrdPullRequest,
  type PrdSession,
} from "@/lib/prd/status";

const item = (id: string, over: Partial<PrdItem> = {}): PrdItem => ({
  id,
  alsoKnownAs: [],
  phase: "1",
  title: `Item ${id}`,
  sections: [],
  mockups: "`sheet-*`",
  tests: "tests",
  stop: null,
  body: null,
  order: 0,
  track: "build",
  ...over,
});
const pr = (over: Partial<PrdPullRequest>): PrdPullRequest => ({
  number: 1,
  title: "",
  branch: "work",
  base: "next",
  state: "open",
  draft: true,
  mergeCommit: null,
  mergedAt: null,
  url: null,
  ...over,
});
const session = (over: Partial<PrdSession>): PrdSession => ({
  itemId: "R1",
  tab: "loki~1",
  state: "working",
  heldReason: null,
  aiTool: "Claude Code",
  model: null,
  machine: "Loki Cloud",
  lastProgressAt: null,
  claimedDone: false,
  ...over,
});
const evidence = (over: Partial<PrdEvidence> = {}): PrdEvidence => ({
  pullRequests: [],
  sessions: [],
  walks: {},
  tests: {},
  isLive: () => false,
  batchBranch: "next",
  ...over,
});

// ── which items a pull request carries ──────────────────────────────────────
assert.deepEqual(itemIdsOf({ title: "[R1] One status module", branch: "x" }), ["R1"]);
assert.deepEqual(itemIdsOf({ title: "[R12] Machines", branch: "x" }), ["R12"], "R12 is not R1");
assert.deepEqual(itemIdsOf({ title: "[R1.1] Flags", branch: "x" }), ["R1.1"], "R1.1 is not R1");
assert.deepEqual(itemIdsOf({ title: "[R1] [R3] two", branch: "x" }).sort(), ["R1", "R3"]);
assert.deepEqual(itemIdsOf({ title: "status", branch: "prd/r0.1a-cleanup" }), ["R0.1a"]);
assert.deepEqual(itemIdsOf({ title: "status", branch: "R12-machines" }), ["R12"]);
assert.deepEqual(itemIdsOf({ title: "status", branch: "r1.status" }), ["R1"]);
assert.ok(
  !itemIdsOf({ title: "R1 without brackets", branch: "refactor/r1x" }).includes("R1"),
  "an ID in a title needs its brackets, and r1x is not R1",
);

// ── the ladder ──────────────────────────────────────────────────────────────
const R1 = item("R1");
assert.equal(statusOf(R1, evidence()).status, "not-started");
assert.equal(statusOf(R1, evidence()).reason, "Nothing links to this item yet.");

assert.equal(statusOf(R1, evidence({ sessions: [session({})] })).status, "in-progress");
assert.equal(
  statusOf(R1, evidence({ pullRequests: [pr({ title: "[R1] status" })] })).status,
  "in-progress",
);
assert.equal(
  statusOf(R1, evidence({ pullRequests: [pr({ title: "[R12] machines" })] })).status,
  "not-started",
  "another item's pull request is not evidence",
);

// Held needs a reason; a held session with none is not shown as held.
{
  const held = statusOf(
    R1,
    evidence({ sessions: [session({ state: "held", heldReason: "swap 72%, the gate is 60%" })] }),
  );
  assert.equal(held.status, "held");
  assert.match(held.reason, /swap 72%/);
  assert.equal(
    statusOf(R1, evidence({ sessions: [session({ state: "held", heldReason: null })] })).status,
    "not-started",
  );
}

const mergedPr = pr({ title: "[R1] status", state: "merged", mergeCommit: "abc", number: 7 });
// Merged into the batch branch is Built, and says what proof is missing.
{
  const built = statusOf(R1, evidence({ pullRequests: [mergedPr] }));
  assert.equal(built.status, "built");
  assert.match(built.reason, /tests passing on the merge commit and its walk/);
  assert.deepEqual(
    built.chips.map((c) => [c.kind, c.met]),
    [
      ["pr-merged", true],
      ["tests", false],
      ["walk", false],
    ],
  );
}
// Merged somewhere else is not Built.
assert.equal(
  statusOf(R1, evidence({ pullRequests: [{ ...mergedPr, base: "main" }] })).status,
  "not-started",
);
// Tests on another commit do not count.
const walk = { R1: { files: ["home-390.png", "home-1280.png"] } };
assert.equal(
  statusOf(
    R1,
    evidence({
      pullRequests: [mergedPr],
      walks: walk,
      tests: { R1: [{ commit: "zzz", passed: true }] },
    }),
  ).status,
  "built",
);
// A failing test keeps it at Built.
assert.equal(
  statusOf(
    R1,
    evidence({
      pullRequests: [mergedPr],
      walks: walk,
      tests: {
        R1: [
          { commit: "abc", passed: true },
          { commit: "abc", passed: false },
        ],
      },
    }),
  ).status,
  "built",
);
const proven = evidence({
  pullRequests: [mergedPr],
  walks: walk,
  tests: { R1: [{ commit: "abc", passed: true }] },
});
assert.equal(statusOf(R1, proven).status, "verified");
// Deleting the walk folder turns it back to Built.
assert.equal(statusOf(R1, { ...proven, walks: {} }).status, "built");
// Live needs the commit in the production build; unknown is not yes.
assert.equal(statusOf(R1, { ...proven, isLive: () => true }).status, "live");
{
  const unknown = statusOf(R1, { ...proven, isLive: () => null });
  assert.equal(unknown.status, "verified");
  assert.ok(unknown.chips.some((c) => c.label === "Production build not read" && !c.met));
}

// ── a session's own claim never moves the status ────────────────────────────
{
  const claimed = statusOf(
    R1,
    evidence({ sessions: [session({ state: "ended", claimedDone: true })] }),
  );
  assert.equal(claimed.status, "not-started");
  assert.ok(claimed.chips.some((c) => c.kind === "claimed" && !c.met));
  assert.match(claimed.reason, /does not count/);
  const stillBuilt = statusOf(
    R1,
    evidence({
      pullRequests: [mergedPr],
      sessions: [session({ state: "ended", claimedDone: true })],
    }),
  );
  assert.equal(stillBuilt.status, "built");
}

// ── the walk ────────────────────────────────────────────────────────────────
assert.equal(walkIsSaved(R1, undefined), false);
assert.equal(walkIsSaved(R1, { files: ["a-390.png"] }), false, "phone alone is not a walk");
assert.equal(walkIsSaved(R1, { files: ["a-390.png", "a-1280.png"] }), true);
assert.equal(walkIsSaved(R1, { files: ["a-390.png", "a-1920.png"] }), true);
assert.equal(walkIsSaved(R1, { files: ["a-1280.png", "a-1920.png"] }), false);

// "Now" that names a merged pull request as open work is pointed out (R119).
const now = nowEntries(
  [
    "## Now / Next / Later (updated)",
    "Text with #1.",
    "**Now (active)**",
    "1. **Terminal fix:** PR #1884,",
    "   with its tests.",
    "2. **Live checks, #1892: merged and live.**",
    "3. **Sessions:** #1894.",
    "",
    "**Next**",
    "3. #1885",
  ].join("\n"),
);
assert.equal(now.length, 3);
assert.deepEqual(
  staleNowEntries(now, [
    pr({ number: 1884, state: "merged" }),
    pr({ number: 1885, state: "merged" }),
    pr({ number: 1892, state: "merged" }),
    pr({ number: 1894, state: "open" }),
  ]),
  ['"Now" still lists #1884 as open work, and it is merged.'],
);
assert.deepEqual(nowEntries("# A PRD\n\nNo list."), []);
assert.equal(walkIsSaved(R1, { files: ["a-1390.png", "a-1280.png"] }), false, "1390 is not 390");
assert.equal(walkIsSaved(R1, { files: ["notes-390.md", "notes-1280.md"] }), false);
const noScreens = item("R0.1", { mockups: null });
assert.equal(walkIsSaved(noScreens, { files: ["gate-reading.txt"] }), true);
assert.equal(walkIsSaved(noScreens, { files: [] }), false);

// ── an alias row (S0, S0b) reads evidence for either ID ─────────────────────
assert.equal(
  statusOf(
    item("S0", { alsoKnownAs: ["S0b"], track: "sign-up", phase: "II" }),
    evidence({ pullRequests: [pr({ title: "[S0b] containment" })] }),
  ).status,
  "in-progress",
);

// ── counts, filters, the next item ──────────────────────────────────────────
{
  const counts = countStatuses(["live", "verified", "built", "held", "not-started", "not-started"]);
  assert.equal(counts.total, 6);
  assert.equal(verifiedCount(counts), 2);
  assert.ok(matchesFilter("built", "needs-proof") && !matchesFilter("verified", "needs-proof"));
  assert.ok(matchesFilter("built", "open") && !matchesFilter("live", "open"));
  assert.ok(matchesFilter("held", "held") && !matchesFilter("in-progress", "held"));

  const items = [
    item("R-1", { phase: "before", order: 0 }),
    item("R0.0", { phase: "0", order: 1 }),
    item("R0.1", { phase: "0", order: 2 }),
    item("S0", { phase: "II", track: "sign-up", order: 3 }),
  ];
  const ev = evidence({ pullRequests: [pr({ title: "[R0.0] align" })] });
  const read = items.map((i) => ({ ...i, ...statusOf(i, ev) }));
  assert.equal(
    nextInQueue(orderQueue(read))?.id,
    "R0.1",
    "the first numbered-phase item nothing links to",
  );
}

console.log("prd-status: ok");
