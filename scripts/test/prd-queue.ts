/**
 * The order a PRD is built in (R53): what blocks other work first, a reason
 * for every place, and the person's own choices kept over Loki's order.
 */
import assert from "node:assert/strict";
import { changesForFile, layItemChanges, ownChanges, type KeptChange } from "@/lib/prd/item-layer";
import type { PrdPageItem } from "@/lib/prd/page-data";
import { nextInQueue, orderQueue } from "@/lib/prd/queue";

let order = 0;
const item = (id: string, over: Partial<PrdPageItem> = {}): PrdPageItem => ({
  id,
  alsoKnownAs: [],
  phase: "1",
  title: `Title ${id}`,
  sections: [],
  mockups: null,
  tests: null,
  stop: null,
  body: null,
  order: order++,
  track: "build",
  status: "not-started",
  reason: "Nothing links to it yet.",
  chips: [],
  session: null,
  ...over,
});
const kept = (itemId: string, kind: KeptChange["kind"], minute: number): KeptChange => ({
  itemId,
  kind,
  comment: kind,
  title: `Title ${itemId}`,
  body: "",
  place: null,
  createdAt: new Date(Date.UTC(2026, 11, 23, 9, minute)),
});
const ids = (q: ReturnType<typeof orderQueue>) => q.map((e) => e.id);
const reason = (q: ReturnType<typeof orderQueue>, id: string) => q.find((e) => e.id === id)!.reason;

// The oldest item is small and low; a newer one blocks two others.
const items = [
  item("R1", { body: "LOW. A nicer icon." }),
  item("R2", { body: "Needs R9 and R1." }),
  item("R3", { body: "See R9 for the wording." }),
  item("R4", { body: "The export, HIGH." }),
  item("R9", { body: "The store. It blocks R3." }),
  item("R10", { phase: "2", body: "HIGH" }),
];
const queue = orderQueue(items);
assert.deepEqual(ids(queue), ["R9", "R1", "R4", "R2", "R3", "R10"]);
assert.equal(nextInQueue(queue)?.id, "R9");
assert.equal(reason(queue, "R9"), "Blocks R2 and R3");
assert.equal(reason(queue, "R2"), "Waits for R9 and R1");
assert.equal(reason(queue, "R4"), "Marked high in the plan");
assert.deepEqual(orderQueue(items), queue, "the same input gives the same order");

// A mention is not a dependency, and what is built holds nobody up.
assert.deepEqual(orderQueue([item("R1", { body: "Like R2." }), item("R2")])[0]!.waitsFor, []);
assert.deepEqual(
  orderQueue([item("R1", { body: "Depends on **R2**." }), item("R2", { status: "built" })])[0]!
    .waitsFor,
  [],
);
// Two that wait for each other do not stop the build.
const circle = [item("R1", { body: "needs R2" }), item("R2", { body: "needs R1" })];
assert.equal(nextInQueue(orderQueue(circle))?.id, "R1");
// What waits for work that goes on, or for an item put off, does not start.
const busy = [item("R1", { body: "needs R2" }), item("R2", { status: "in-progress" })];
assert.equal(nextInQueue(orderQueue(busy)), null);
assert.equal(nextInQueue(orderQueue(busy, [kept("R1", "pin", 1)]))?.id, "R1");
const off = [item("R1", { body: "needs R2" }), item("R2")];
assert.equal(nextInQueue(orderQueue(off, [kept("R2", "defer", 1)])), null);
// Only what is open and part of this build is in the order.
assert.deepEqual(
  orderQueue([
    item("R1", { status: "held" }),
    item("R2", { status: "in-progress" }),
    item("R3", { phase: "before" }),
    item("S1", { track: "sign-up" }),
  ]),
  [],
);

// The person's choices stand, whatever Loki would do.
const chosen = [kept("R1", "pin", 1), kept("R9", "defer", 2), kept("R4", "skip", 3)];
const mine = orderQueue(items, chosen);
assert.deepEqual(ids(mine), ["R1", "R2", "R3", "R10", "R9", "R4"]);
assert.equal(reason(mine, "R1"), "You pinned it");
assert.equal(mine[0]!.choice!.at, "2026-12-23T09:01:00.000Z");
assert.match(reason(mine, "R2"), /after what you pinned$/);
assert.equal(reason(mine, "R9"), "You put it off");
const only = orderQueue([items[4]!, items[3]!], chosen);
assert.equal(nextInQueue(only), null, "what was put off or refused is never picked");
assert.equal(ids(orderQueue(items, [...chosen, kept("R10", "pin", 9)]))[0], "R10");
assert.equal(
  reason(orderQueue(items, [kept("R2", "pin", 1)]), "R2"),
  "You pinned it; it waits for R9 and R1",
);

// A choice is not a change to the PRD: not written into it, not in the list.
assert.deepEqual(layItemChanges(items, chosen), items);
assert.deepEqual(ownChanges(chosen), []);
assert.deepEqual(changesForFile(chosen, 1500), { words: "", count: 0, of: 0 });

console.log("prd-queue: ok");
