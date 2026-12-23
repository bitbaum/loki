/**
 * A finding filed twice is one item with both reports; one that goes against
 * a decision is held and names both sides (R54).
 */
import assert from "node:assert/strict";
import { createPrdPrompt, changePrdPrompt } from "@/lib/prd/create";
import {
  findingPrompt,
  openContradiction,
  parseFinding,
  sameWords,
  withContradiction,
  withReport,
} from "@/lib/prd/finding";
import { buildPrdPage } from "@/lib/prd/page-data";
import { heldNow } from "@/lib/prd/at-a-glance";
import type { PrdItem } from "@/lib/prd/parse";

const item = (id: string, title: string, body: string | null = null): PrdItem => ({
  ...{ id, title, body, alsoKnownAs: [], phase: "0", sections: [] },
  ...{ mockups: null, tests: null, stop: null, order: 0, track: "build" as const },
});
const items = [
  item("R1", "Pay with one tap", "The customer pays with one tap at the till."),
  item("R2", "Receipts by email", "A receipt goes out by email after each payment."),
];
const decisions = [
  { id: "D1", decision: "Cash only at the till", recommendation: "No cards.", why: "" },
];

// The same finding from a second tester, in nearly the same words.
const again = { title: "Pay with one tap", body: "At the till the customer pays with one tap." };
assert.deepEqual(sameWords(items, again), {
  kind: "same",
  id: "R1",
  title: "Pay with one tap",
  why: null,
});
assert.equal(sameWords(items, { title: "Opening hours", body: "Show when the shop opens." }), null);
const both = withReport(
  withReport(items[0]!.body, again, "23 Dec 2026, 10:00 Europe/Zurich"),
  again,
  "23 Dec 2026, 11:00 Europe/Zurich",
);
assert.match(both, /^The customer pays with one tap at the till\./, "the item keeps its text");
assert.equal(both.match(/\*\*Also reported/g)?.length, 2, "both reports are kept");

// A model's reading counts only for something that is really in the PRD.
const say = (o: object) => parseFinding(JSON.stringify(o), items, decisions);
assert.equal(say({ kind: "same", id: "R2", why: "Both are receipts." })?.id, "R2");
assert.equal(say({ kind: "same", id: "R9" }), null);
assert.equal(say({ kind: "same", id: "D1" }), null, "a decision is not work");
assert.equal(say({ kind: "new", id: null }), null);
assert.equal(parseFinding("I could not say.", items, decisions), null);
const against = say({ kind: "against", id: "D1", why: "Cards are not cash." })!;
assert.equal(against.title, "Cash only at the till");
const prompt = findingPrompt(items, decisions, again);
assert.match(prompt, /R1: Pay with one tap\. The customer pays/);
assert.match(prompt, /D1: Cash only at the till No cards\./);

// Kept, marked, held, and never the next thing a session builds.
const cards = item("R3", "Pay by card", withContradiction("Cards work at the till.", against));
assert.equal(
  openContradiction(cards.body),
  'Contradicts D1. D1 says "Cash only at the till". Cards are not cash. Which one holds?',
);
assert.equal(openContradiction(items[0]!.body), null);
const page = buildPrdPage({
  slug: "shop",
  file: "docs/prd/shop/PRD.md",
  prd: {
    ...{ title: "Shop", version: "1", versionDate: null, decisions, stopPoints: [], problems: [] },
    items: [cards, ...items],
    phases: [{ key: "0", title: "the till" }],
  },
  evidence: {
    ...{ pullRequests: [], sessions: [], walks: {}, tests: {} },
    ...{ isLive: () => null, batchBranch: "next" },
  },
  now: new Date("2026-12-23T12:00:00Z"),
});
assert.equal(page.nextItemId, "R1");
assert.deepEqual(
  heldNow(page.phases[0]!.items).map((h) => h.id),
  ["R3"],
);

// Sessions that write the file follow the same rules, in one order.
const at = new Date("2026-12-23T12:00:00Z");
const made = createPrdPrompt({
  ...{ project: "Shop", title: "Shop", words: "One tap.", saidAt: at, batchBranch: "next" },
});
const order = ["the vision", "the approach and its reasoning", "the open queue", "then Done"];
const places = order.map((w) => made.indexOf(w));
assert.ok(
  places.every((p, i) => p > (places[i - 1] ?? -1)),
  String(places),
);
const changed = changePrdPrompt({
  ...{ slug: "shop", version: "1", section: null, words: "x", saidAt: at, batchBranch: "next" },
});
for (const text of [made, changed]) assert.match(text, /\*\*Contradicts <ID>:\*\*/);
assert.ok(made.length + 1500 < 4000 + 500, `the brief still fits: ${made.length}`);
console.log("prd-finding: ok");
