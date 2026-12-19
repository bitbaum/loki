// The PRD reader (src/lib/prd/parse.ts): the fixed shapes of a PRD file become
// items, decisions, stop points and phases, and what the file gets wrong is
// reported instead of dropped.
// Run: npx tsx scripts/test/prd-parse.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { isPrdItemId, parsePrd, splitTableRow } from "@/lib/prd/parse";

const prd = parsePrd(readFileSync("scripts/test/fixtures/prd/sample-prd.md", "utf8"));

assert.equal(prd.title, "Corner shop: the PRD a build follows");
assert.equal(prd.version, "1.2");
assert.equal(prd.versionDate, "3 Jan 2027, about 09:00 Europe/Zurich");

// Every valid index row is an item, in index order; the table after the
// appendix is not part of it.
assert.deepEqual(
  prd.items.map((i) => i.id),
  ["R0.1", "R0.1a", "R1", "R2", "S0"],
);
assert.deepEqual(
  prd.items.map((i) => i.order),
  [0, 1, 2, 3, 4],
);
const byId = new Map(prd.items.map((i) => [i.id, i]));
assert.equal(byId.get("R1")?.title, "Status module", "Markdown is stripped from a title");
assert.equal(byId.get("R1")?.phase, "1");
assert.deepEqual(byId.get("R2")?.sections, ["4", "6.1"]);
assert.equal(
  byId.get("R2")?.mockups,
  "`shelf-a|shelf-b`, `till-*`",
  "a bar in a code span is text",
);
assert.equal(byId.get("R2")?.stop, "1 (D1)");
assert.equal(byId.get("R0.1")?.mockups, null, "a dash means none");
assert.equal(byId.get("R0.1")?.stop, null);
assert.deepEqual(byId.get("S0")?.alsoKnownAs, ["S0b"]);
assert.equal(byId.get("S0")?.track, "sign-up");
assert.equal(byId.get("R2")?.track, "build");

// An item's own text comes from the plan, with its sub-entries, and stops at
// the next entry.
assert.equal(
  byId.get("R0.1")?.body,
  "- **R0.1** Confirm the gate of the machine the session runs on.",
);
assert.equal(
  byId.get("R0.1a")?.body,
  "- **R0.1a** **Clean up**, regenerable files only.\n  - Measure before and after.\n  - Never remove backups.",
);
assert.equal(byId.get("S0")?.body, null, "an item the plan does not describe has no text");

// What is wrong with the file is said.
assert.ok(prd.problems.some((p) => /"Rubbish" is not an item ID/.test(p)));
assert.ok(prd.problems.some((p) => /R2 is listed twice/.test(p)));
assert.equal(prd.problems.length, 2);

assert.deepEqual(prd.decisions, [
  { id: "D1", decision: "Card or cash", recommendation: "**Both**", why: "people carry either" },
  {
    id: "D2",
    decision: "Opening hours",
    recommendation: "**9 to 6**",
    why: "the street is empty before",
  },
]);
assert.deepEqual(
  prd.stopPoints.map((s) => s.number),
  [0, 1, 2],
);
assert.equal(prd.stopPoints[2].text, "After the first phase: report and continue.");
assert.deepEqual(prd.phases, [
  { key: "0", title: "repair" },
  { key: "1", title: "the shop" },
]);

// A file with no index says so and has no items.
{
  const empty = parsePrd("# Notes\n\nNothing here.\n");
  assert.deepEqual(empty.items, []);
  assert.equal(empty.version, null);
  assert.ok(empty.problems.some((p) => /Appendix D/.test(p)));
}

assert.deepEqual(splitTableRow("| a | `b|c` | d \\| e |"), ["a", "`b|c`", "d | e"]);
for (const id of ["R12", "R0.1a", "R-1", "S0b", "R16.3", "S7"]) assert.ok(isPrdItemId(id), id);
for (const id of ["D12", "R", "R1.", "r12", "R1.2.3", "Rubbish"]) assert.ok(!isPrdItemId(id), id);

// The redesign PRD itself, where this checkout has it. It is a private folder
// that is not part of the repository, so the check runs only when it is there:
// every row of its item index becomes an item (PRD 0.9).
const REDESIGN = "docs/prd/loki-redesign/LOKI-REDESIGN-PRD.md";
if (existsSync(REDESIGN)) {
  const text = readFileSync(REDESIGN, "utf8");
  const real = parsePrd(text);
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^## Appendix D/.test(l));
  const rows = lines
    .slice(start + 1)
    .filter((l, i, all) => all.slice(0, i).every((p) => !/^## |^---/.test(p)))
    .filter((l) => /^\| (?:R|S)/.test(l)).length;
  assert.ok(rows > 40, "the redesign PRD has an item index");
  assert.equal(real.items.length, rows, "every index row is an item");
  assert.deepEqual(real.problems, []);
  assert.ok(real.items.every((i) => i.title.length > 0 && i.phase.length > 0));
  assert.ok(real.decisions.length >= 50);
  assert.equal(real.stopPoints.length, 14);
  console.log(`prd-parse: the redesign PRD reads as ${real.items.length} items`);
}

// A version line that carries on into a sentence gives the date alone.
{
  const loose = parsePrd(
    "# T\n\n**Version 1.0**, 15 December 2026. This is a public specification. See the [guide](x.md).\n",
  );
  assert.equal(loose.version, "1.0");
  assert.equal(loose.versionDate, "15 December 2026");
}

// The second row cannot claim the first row's merge via an alias. Rejection
// must leave the unused primary ID available for a later, corrected row.
{
  const parsed = parsePrd(
    [
      "## Appendix D",
      "| ID | Phase | Item |",
      "| R930, R100 | 5 | Compute |",
      "| R956, R930 | 5 | Incorrect reference |",
      "| R957, R100 | 5 | Shared alias |",
      "| R958, R958 | 5 | Self reference |",
      "| R956, R957 | 5 | Independent |",
    ].join("\n"),
  );
  assert.deepEqual(
    parsed.items.map((i) => [i.id, ...i.alsoKnownAs]),
    [
      ["R930", "R100"],
      ["R956", "R957"],
    ],
  );
  assert.equal(parsed.problems.length, 3);
  for (const [i, id] of ["R930", "R100", "R958"].entries()) {
    assert.ok(parsed.problems[i].includes(id + " is listed twice"));
  }
}
console.log("prd-parse: ok");
