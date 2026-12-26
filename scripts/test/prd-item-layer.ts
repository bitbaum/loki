/**
 * An account's own changes to a PRD's list (R47): added, removed and moved
 * items show at once with their time, an ID is never given twice, and a
 * change that reached the file does nothing more.
 */
import assert from "node:assert/strict";
import {
  changesForFile,
  layItemChanges,
  nextItemId,
  ownChanges,
  placeAfterStep,
  type KeptChange,
} from "@/lib/prd/item-layer";
import type { PrdItem } from "@/lib/prd/parse";

const item = (id: string, phase: string, order: number): PrdItem => ({
  id,
  alsoKnownAs: [],
  phase,
  title: `Title ${id}`,
  sections: [],
  mockups: null,
  tests: null,
  stop: null,
  body: null,
  order,
  track: "build",
});
const file = [item("R1", "0", 0), item("R2", "0", 1), item("R3", "0", 2), item("R7", "1", 3)];
let minute = 0;
const change = (over: Partial<KeptChange> & Pick<KeptChange, "itemId" | "kind">): KeptChange => ({
  comment: "c",
  title: `Title ${over.itemId}`,
  body: "b",
  place: null,
  createdAt: new Date(Date.UTC(2026, 11, 23, 12, minute++)),
  ...over,
});
const ids = (items: readonly PrdItem[]) => items.map((i) => i.id);

assert.deepEqual(ids(layItemChanges(file, [])), ["R1", "R2", "R3", "R7"]);

// Added at the end of its phase, before the next phase's items.
const add = change({
  itemId: "R8",
  kind: "add",
  title: "One tap",
  place: { phase: "0", after: "R3" },
});
const added = layItemChanges(file, [add]);
assert.deepEqual(ids(added), ["R1", "R2", "R3", "R8", "R7"]);
assert.equal(added[3]!.added, true);
assert.deepEqual(
  added.map((i) => i.order),
  [0, 1, 2, 3, 4],
);

// Moved: one step at a time, never out of its phase.
const up = placeAfterStep(file, "R3", "up");
assert.deepEqual(up, { phase: "0", after: "R1" });
assert.deepEqual(ids(layItemChanges(file, [change({ itemId: "R3", kind: "move", place: up })])), [
  "R1",
  "R3",
  "R2",
  "R7",
]);
const first = placeAfterStep(file, "R2", "up");
assert.deepEqual(first, { phase: "0", after: null });
assert.deepEqual(
  ids(layItemChanges(file, [change({ itemId: "R2", kind: "move", place: first })])),
  ["R2", "R1", "R3", "R7"],
);
assert.equal(placeAfterStep(file, "R1", "up"), null);
assert.equal(placeAfterStep(file, "R3", "down"), null, "the phase ends there");
assert.deepEqual(placeAfterStep(file, "R1", "down"), { phase: "0", after: "R2" });

// A number merged work already carries is passed over; another plan's R941 is no reason to jump.
assert.equal(nextItemId(file, []), "R8");
assert.equal(nextItemId(file, [], ["R8", "R9.1", "R941"]), "R10");

// Removed, whatever order the changes are read in; its ID is not used again.
const gone = change({ itemId: "R8", kind: "remove", title: "One tap" });
assert.deepEqual(ids(layItemChanges(file, [gone, add])), ["R1", "R2", "R3", "R7"]);
assert.equal(nextItemId(file, []), "R8");
assert.equal(nextItemId(file, [add, gone]), "R9");

// In the file by now: the file's own wording and place win.
const written = [...file, { ...item("R8", "1", 4), title: "One tap, as built" }];
const now = layItemChanges(written, [add]);
assert.deepEqual(ids(now), ["R1", "R2", "R3", "R7", "R8"]);
assert.equal(now[4]!.title, "One tap, as built");
assert.equal(now[4]!.added, undefined);

// Listed newest first with its time; only an item's newest change is undone.
const reworded = change({ itemId: "R8", kind: "reword", comment: "plainer" });
const list = ownChanges([add, reworded, change({ itemId: "R1", kind: "remove" })]);
assert.deepEqual(
  list.map((c) => [c.item, c.kind, c.undoable]),
  [
    ["R1", "remove", true],
    ["R8", "reword", true],
    ["R8", "add", false],
  ],
);
assert.match(list[0]!.at, /^2026-12-23T12:/);

// For the file: whole changes only, oldest first, and how many of them fit.
const all = changesForFile([gone, add], 1500);
assert.deepEqual([all.count, all.of], [2, 2]);
assert.match(all.words, /^- Add R8 to phase 0: "One tap"\. b\n- Remove R8 \(One tap\)\.$/);
assert.deepEqual(changesForFile([add], 10), { words: "", count: 0, of: 1 });

console.log("prd-item-layer: ok");
