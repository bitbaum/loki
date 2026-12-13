// What a build suggests the PRD should say (lib/prd/suggestions; redesign PRD
// 9A.3, R5.5). Pure.
import assert from "node:assert/strict";
import { parsePrdSuggestions } from "../../src/lib/prd/suggestions";

const file = `# Suggestions for the PRD from this build

None of these changes the PRD. 2 of them were found on 10 Dec.

1. **Walk evidence for an item with no screens.** 9A asks for pictures at 390
   and 1280. Items such as R0.4, R1.1 or R21 have no screen. Suggest the PRD
   say what counts for them.
2. **"Live" after a squash release.** No item's merge commit is on main, so
   Live cannot be read from it (R5.6).

3. A suggestion with no bold title. It still has a reason.

## Not suggestions

1. This list is under another heading and is read too, as written.
`;
const got = parsePrdSuggestions(file);
assert.deepEqual(
  got.map((s) => [s.n, s.title]),
  [
    [1, "Walk evidence for an item with no screens"],
    [2, '"Live" after a squash release'],
    [3, "A suggestion with no bold title"],
    [1, "This list is under another heading and is read too, as written"],
  ],
);
// The reason is kept whole, its lines joined.
assert.equal(
  got[0]!.text,
  "9A asks for pictures at 390 and 1280. Items such as R0.4, R1.1 or R21 have no screen. Suggest the PRD say what counts for them.",
);
assert.equal(got[2]!.text, "It still has a reason.");
// The PRD items a suggestion names.
assert.deepEqual(got[0]!.items, ["R0.4", "R1.1", "R21"]);
assert.deepEqual(got[1]!.items, ["R5.6"]);
// The file's introduction is not a suggestion ("2 of them" is not item 2).
assert.ok(!got.some((s) => /None of these/.test(`${s.title} ${s.text}`)));
// Nothing to read: nothing suggested.
assert.deepEqual(parsePrdSuggestions(""), []);
assert.deepEqual(parsePrdSuggestions("# Only a heading\n\nand a paragraph."), []);
console.log("prd-suggestions: ok");
