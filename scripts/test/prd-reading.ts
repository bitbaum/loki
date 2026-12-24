// Reading a PRD as it is written: the groups its phase cells make, what waits
// for what, what shipped since a version, where a cited section stands, which
// plan a commit and a walk folder belong to, and where a new plan's IDs start
// (R48, R50, R119, R5.6.1, R5.6.4). Pure.
// Run: npx tsx scripts/test/prd-reading.ts
import assert from "node:assert/strict";
import { groupByPhase, phaseGroup, phaseWaitsFor } from "@/lib/prd/phases";
import { shippedSince, statesTime, versionMoment } from "@/lib/prd/shipped";
import { findCited, orderProblem, sectionIndex, splitSections } from "@/lib/prd/sections";
import { freeHundred } from "@/lib/prd/load";
import { itemsForPlan, setsOfPlan, trailerItems } from "@/lib/prd/mirror";
import { versionOfFile } from "@/lib/prd/changes";

// ── Phases ──────────────────────────────────────────────────────────────────
const cells = ["later (3)", "next (right after R85)", "2", "after R40", "now", "before", "next"];
assert.deepEqual(
  groupByPhase(cells.map((phase) => ({ phase }))).map((g) => [g.label, g.items.length]),
  [
    ["Before the build", 1],
    ["Now", 1],
    ["Next", 2],
    ["Phase 2", 1],
    ["After other items", 1],
    ["Later", 1],
  ],
);
for (const cell of cells) {
  const g = phaseGroup(cell);
  assert.equal(phaseGroup(g.key).key, g.key, `the key of "${cell}" reads back as its group`);
}
assert.equal(phaseGroup("after the release").queued, false);
assert.equal(phaseGroup("after R40").queued, true, "after an item is not after the release");
assert.deepEqual(phaseWaitsFor("next (right after R85, before R92)"), ["R85"]);
assert.deepEqual(phaseWaitsFor("after R31, R32"), ["R31", "R32"]);
assert.deepEqual(phaseWaitsFor("2"), []);

// ── The version's moment, and what was merged after it ──────────────────────
assert.equal(
  versionMoment("20 December 2026, 14:05 Europe/Zurich", null),
  "2026-12-20T13:05:00.000Z",
);
assert.equal(statesTime("20 December 2026"), false);
assert.equal(
  versionMoment("20 Dec 2026", "2026-12-20T09:00:00Z"),
  "2026-12-20T09:00:00.000Z",
  "no time of day: the file's own change, when it is that day",
);
assert.equal(versionMoment(null, null), null);
const commit = (sha: string, date: string, title: string) => ({
  sha,
  date,
  title,
  message: title,
  url: null,
  parents: [],
});
const commits = [
  commit("c", "2026-12-21T10:00:00Z", "feat(prd): [R47] speak a change (#12)"),
  commit("b", "2026-12-20T15:00:00Z", "fix: the till (#11)"),
  commit("a", "2026-12-20T10:00:00Z", "chore: before the version (#10)"),
] as unknown as Parameters<typeof shippedSince>[0];
const shipped = shippedSince(commits, "2026-12-20T13:05:00.000Z", (sha) => sha === "b");
assert.deepEqual(
  shipped?.merges.map((m) => [m.number, m.title, m.live]),
  [
    [12, "[R47] speak a change", false],
    [11, "The till", true],
  ],
);
assert.equal(shipped?.live, 1);
assert.equal(
  shippedSince(commits, null, () => null),
  null,
  "no moment, nothing claimed",
);

// ── A cited section ─────────────────────────────────────────────────────────
const index = sectionIndex(
  splitSections(
    "Intro\n\n## 7. Machines\ntext\n### 7.11 Shared **compute**\ntext\n```\n### 7.12 not a heading\n```\n## 9A. The page\ntext",
  ),
);
assert.deepEqual(findCited(index, "7.11"), { section: 1, part: "7.11 Shared compute" });
assert.deepEqual(findCited(index, "7.12"), { section: 1 }, "the closest heading above it");
assert.deepEqual(findCited(index, "9A"), { section: 2 });
assert.equal(findCited(index, "12"), null);

// The plan's parts in their order (R54); a part that is not there is not missed.
const titled = (...titles: string[]) => titles.map((title, i) => ({ index: i, title, level: 2 }));
assert.equal(orderProblem(titled("1. Vision", "3. Build plan", "4. Done")), null);
assert.equal(
  orderProblem(titled("1. Vision", "2. Done", "3. Open queue")),
  "The plan reads out of order: Done stands before the open queue.",
);

// ── Whose work a commit is, when two plans both have an R1 ──────────────────
const scope = { slug: "shop", others: ["shipping"] };
const named = (line: string) => itemsForPlan(trailerItems(`feat: x\n\n${line}`), scope);
assert.deepEqual(named("PRD: R1, R2"), ["R1", "R2"], "no plan named: it counts here");
assert.deepEqual(named("PRD: shop R1"), ["R1"]);
assert.equal(named("PRD: shipping R1"), null, "another plan's work is not this one's");
const file = { files: ["phone.png"] };
assert.deepEqual(
  setsOfPlan(
    { shop: {}, shipping: { R1: file }, "2027-01": { R1: file }, other: { R9: file } },
    new Set(["R1"]),
    scope,
  ),
  ["shop", "2027-01"],
);

assert.equal(freeHundred(["R1", "R140.1", "R201"]), 300);
assert.equal(freeHundred([]), 100);
assert.equal(versionOfFile("versions/LOKI-PRD.v5.9-2332.md"), "5.9");
assert.equal(versionOfFile("PRD.v4.md"), "4");
console.log("prd-reading: ok");
