/**
 * The plan page's words for a drawing: a part is named the way a person
 * would point at it, a change is found by where it happened, and the wall's
 * counts come from the pieces.
 *
 *   npx tsx scripts/test/walkthrough-parts.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { WalkthroughSchema, type Screen } from "../../src/lib/walkthrough/model";
import { changeLine, changedPlaces, countFor, partName } from "../../src/lib/walkthrough/parts";

const was: Screen = {
  blocks: [
    { kind: "title", text: "Compute" },
    { kind: "tabs", items: ["Machines", "Inference", "Speed"], active: 0 },
    { kind: "button", label: "They said yes" },
    { kind: "card", blocks: [{ kind: "row", label: "Loki Cloud", value: "Online" }] },
  ],
};

assert.equal(partName(was.blocks[0]!), "the title “Compute”");
assert.equal(partName(was.blocks[1]!), "the Machines / Inference / Speed tabs");
assert.equal(partName(was.blocks[2]!), "the “They said yes” button");
assert.equal(partName(was.blocks[3]!), "the “Loki Cloud” card");
// A long label is cut, so the name fits one line.
assert.ok(
  partName({ kind: "text", text: "A sentence that goes on for much longer than a name should" })
    .length < 50,
);

const now: Screen = {
  blocks: [was.blocks[0]!, was.blocks[1]!, { kind: "button", label: "Publish it" }, was.blocks[3]!],
};
assert.deepEqual(changedPlaces(was, now), [2]);
assert.equal(changeLine(was, now), "Changed the “Publish it” button.");
assert.deepEqual(changedPlaces(was, was), []);
assert.equal(changeLine(was, was), "Nothing on this screen changed.");
assert.equal(changeLine(was, { blocks: was.blocks.slice(0, 3) }), "Removed a part.");

// The wall's counts are the committed pieces, counted.
const w = WalkthroughSchema.parse(
  JSON.parse(fs.readFileSync("docs/prd/compute-continuity/WALKTHROUGH.json", "utf8")),
);
const live = w.paths.filter((p) => p.status === "live").length;
assert.equal(countFor(w.paths, "works"), live);
// Built and not proven or switched on is its own pile: every piece is in exactly one of the three.
const built = countFor(w.paths, "built");
assert.equal(built, w.paths.filter((p) => p.status === "built-off" || p.status === "built").length);
assert.equal(countFor(w.paths, "not-built"), w.paths.length - live - built);
assert.equal(countFor(w.paths, "all"), w.paths.length);
assert.equal(countFor(w.paths, "needs-you"), w.paths.filter((p) => p.ask).length);

console.log("✓ walkthrough-parts: parts are named in words; a change is found where it happened");
