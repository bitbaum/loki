// Two marks a PRD file can carry on an item (src/lib/prd/parse.ts):
// "Linked evidence" names the merged pull request that built an item whose ID
// that change did not carry (R911), and "Dropped" takes an item out of the
// build while keeping it in sight. Neither is a way to type a status: a link
// to something that is not merged counts for nothing.
// Run: npx tsx scripts/test/prd-linked-dropped.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextItemId } from "@/lib/prd/item-layer";
import { mergedFrom, type BranchCommit } from "@/lib/prd/mirror";
import { buildPrdPage } from "@/lib/prd/page-data";
import { droppedMark, linkedEvidence, parsePrd } from "@/lib/prd/parse";
import { statusOf, type PrdEvidence } from "@/lib/prd/status";

const FILE = `# Shop

**Version 1.0**, 3 Jan 2027.

### Phase 1: the shop

- **R1** The till.
  **Linked evidence:** #40, #41
- **R2** The shelf.
- **R3** The awning.
  **Dropped 5 Jan 2027:** the landlord forbids it.
- **R4** The sign.
  **Dropped:**

## Appendix D: item index

| ID | Phase | Item | Sections it needs | Mockups | Tests and evidence | Stop |
|---|---|---|---|---|---|---|
| R1 | 1 | Till | 1 | — | till test | — |
| R2 | 1 | Shelf | 1 | — | shelf test | — |
| R3 | 1 | Awning | 1 | — | awning test | — |
| R4 | 1 | Sign | 1 | — | sign test | — |
`;

const prd = parsePrd(FILE);

// ── the marks ───────────────────────────────────────────────────────────────
assert.deepEqual(linkedEvidence("**Linked evidence:** #40, #41 and #40"), [40, 41]);
assert.deepEqual(linkedEvidence("see #40"), [], "a number needs the mark");
assert.deepEqual(linkedEvidence(null), []);
assert.deepEqual(droppedMark("**Dropped 5 Jan 2027:** too dear."), {
  when: "5 Jan 2027",
  reason: "too dear.",
});
assert.deepEqual(droppedMark("**Dropped:** too dear."), { when: null, reason: "too dear." });
assert.equal(droppedMark("**Dropped 5 Jan 2027:**"), null, "no reason drops nothing");
assert.equal(droppedMark("It was dropped: too dear."), null, "prose is not the mark");

// ── a dropped item leaves the build and stays in sight ──────────────────────
assert.deepEqual(
  prd.items.map((i) => i.id),
  ["R1", "R2", "R4"],
);
assert.deepEqual(
  prd.dropped?.map((d) => [d.id, d.dropped?.when, d.dropped?.reason]),
  [["R3", "5 Jan 2027", "the landlord forbids it."]],
);
assert.ok(
  prd.problems.some((p) => p.startsWith("R4 is marked dropped without a reason")),
  "a mark with no reason is said, and the item is still listed",
);
assert.deepEqual(prd.items[0]?.linked, [40, 41]);
assert.equal(prd.items[1]?.linked, undefined);

// ── a linked pull request counts once it is merged, and says it was linked ──
const commits: BranchCommit[] = [
  { sha: "ccc3", title: "chore: tidy (#42)", date: null, url: null },
  { sha: "bbb2", title: "feat: the till and more (#41)", date: null, url: null },
  { sha: "aaa1", title: "[R2] the shelf (#39)", date: null, url: null },
];
assert.deepEqual(
  mergedFrom(commits, "main").map((m) => m.number),
  [39],
  "without a link only a commit that carries an ID is evidence",
);
const merged = mergedFrom(commits, "main", new Set(prd.items.flatMap((i) => i.linked ?? [])));
assert.deepEqual(
  merged.map((m) => m.number),
  [41, 39],
);
const evidence: PrdEvidence = {
  pullRequests: merged,
  sessions: [],
  walks: {},
  tests: {},
  isLive: () => true,
  batchBranch: "main",
  defaultBranch: "main",
};
const [r1, r2, r4] = prd.items;
const till = statusOf(r1!, evidence);
assert.equal(till.status, "built", "linked and merged: built, its proof still asked for");
assert.ok(till.chips.some((c) => c.label === "PR #41 merged into main · linked in the PRD"));
assert.ok(till.chips.some((c) => c.kind === "walk" && !c.met));
const shelf = statusOf(r2!, evidence);
assert.ok(shelf.chips.some((c) => c.label === "PR #39 merged into main"));
assert.equal(statusOf(r4!, evidence).status, "not-started");
// A link to a pull request that is not merged is no evidence.
assert.equal(
  statusOf({ ...r4!, linked: [77] }, evidence).status,
  "not-started",
  "a number nobody merged counts for nothing",
);
assert.equal(
  statusOf(
    { ...r4!, linked: [77] },
    {
      ...evidence,
      pullRequests: [
        {
          number: 77,
          title: "the sign",
          branch: "sign",
          base: "main",
          state: "open",
          draft: false,
          mergeCommit: null,
          mergedAt: null,
          url: null,
        },
      ],
    },
  ).status,
  "not-started",
  "an open pull request that is only linked does not start the item",
);

// ── the page ────────────────────────────────────────────────────────────────
const page = buildPrdPage({
  slug: "shop",
  file: "docs/prd/shop/PRD.md",
  prd,
  evidence,
  now: new Date("2027-01-06T00:00:00Z"),
});
assert.equal(page.counts.total, 3, "a dropped item is not counted");
assert.ok(!page.queue.some((q) => q.id === "R3"), "and never queued");
assert.deepEqual(page.dropped, [
  { id: "R3", title: "Awning", when: "5 Jan 2027", reason: "the landlord forbids it." },
]);
// Its ID is never given to another item.
assert.equal(
  nextItemId(
    [...prd.items, ...(page.dropped ?? []).map((d) => ({ id: d.id, alsoKnownAs: [] }))],
    [],
  ),
  "R5",
);
assert.equal(
  nextItemId(
    [
      { id: "R1", alsoKnownAs: [] },
      { id: "R3", alsoKnownAs: [] },
    ],
    [],
  ),
  "R4",
);

// ── Loki's own plan reads cleanly, and every link in it is a number ─────────
{
  const own = parsePrd(readFileSync("docs/prd/compute-continuity/PRD.md", "utf8"));
  assert.deepEqual(own.problems, []);
  assert.equal(own.items.length + (own.dropped?.length ?? 0), 56, "no item is lost");
  assert.ok(
    own.items.some((i) => (i.linked?.length ?? 0) > 0),
    "the items built inside another change link it",
  );
}

console.log("prd-linked-dropped: ok");
