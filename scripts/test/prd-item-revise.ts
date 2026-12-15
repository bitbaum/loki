/**
 * A PRD item reworded by a comment: the model's answer is checked, the newest
 * kept change per item is what shows, and an item nobody changed is untouched.
 */
import assert from "node:assert/strict";
import {
  ITEM_COMMENT_MAX,
  parseItemRevision,
  reviseItemUser,
  withItemChanges,
} from "@/lib/prd/revise-item";
import { CHANGED_ITEM_BRIEF } from "@/lib/prd/item-brief";

assert.deepEqual(
  parseItemRevision('```json\n{"title":"One setting","body":"Says where checks run."}\n```'),
  {
    title: "One setting",
    body: "Says where checks run.",
  },
);
// Refused: no JSON, a missing part, an empty text, a title as long as an essay.
assert.equal(parseItemRevision("I would rather not."), null);
assert.equal(parseItemRevision('{"title":"One setting"}'), null);
assert.equal(parseItemRevision('{"title":"One setting","body":"  "}'), null);
assert.equal(parseItemRevision(JSON.stringify({ title: "x".repeat(400), body: "ok" })), null);

assert.ok(reviseItemUser({ title: "T", body: null }, "c").includes("(none yet)"));
assert.ok(
  reviseItemUser({ title: "T", body: "B" }, "x".repeat(ITEM_COMMENT_MAX * 2)).length <
    ITEM_COMMENT_MAX + 80,
);

const items = [
  { id: "R1", title: "First", body: "One.", phase: "1" },
  { id: "R2", title: "Second", body: null, phase: "1" },
];
const at = (m: number) => new Date(Date.UTC(2026, 11, 15, 12, m));
const out = withItemChanges(items, [
  { itemId: "R1", comment: "shorter", title: "First, shorter", body: "1.", createdAt: at(1) },
  { itemId: "R1", comment: "plainer", title: "First, plain", body: "One thing.", createdAt: at(5) },
  { itemId: "R9", comment: "gone", title: "x", body: "y", createdAt: at(2) },
]);
assert.equal(out[0]!.title, "First, plain");
assert.equal(out[0]!.body, "One thing.");
assert.deepEqual(out[0]!.yourChanges, ["shorter", "plainer"]);
// Everything that is not the wording stays the file's.
assert.equal(out[0]!.phase, "1");
assert.equal(out[1], items[1]);
assert.equal(withItemChanges(items, [])[0], items[0]);
assert.match(CHANGED_ITEM_BRIEF, /write it into the PRD file/);

console.log(
  "✓ prd-item-revise: an answer is checked; the newest change shows; the rest is untouched",
);
