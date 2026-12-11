// Loki's business model write-up (lib/admin/business-writeup,
// lib/business/writeup; redesign PRD 8.2, 9.2 point 2, 9.4): five sections in
// a fixed order, composed from sources; no figure typed.
import assert from "node:assert/strict";
import fs from "node:fs";
import { lokiWriteup } from "../../src/lib/admin/business-writeup";
import { deckFigures } from "../../src/lib/admin/deck-figures";
import { buildWriteup } from "../../src/lib/business/writeup";
import { PRICING_PLANS, PRICING_PROMISE } from "../../src/config/plans";

const none = { state: "not-set" } as const;
const sections = lokiWriteup({
  figures: deckFigures({ metrics: null, finance: none }),
  finance: none,
  paymentsOpen: false,
});
assert.deepEqual(
  sections.map((s) => s.title),
  ["What we charge for", "How we charge", "What it costs us", "Is it sustainable", "Who buys"],
);
const by = Object.fromEntries(sections.map((s) => [s.id, s]));
// The words Pricing shows, and Pricing's own plans and prices.
assert.equal(by["charge-for"]!.paragraphs[0], PRICING_PROMISE);
const personal = PRICING_PLANS.find((p) => p.key === "personal")!;
assert.ok(
  by["charge-for"]!.figures.some((f) => f.value === `CHF ${personal.priceMonthly} a month`),
);
// The state of paying is read, not assumed.
assert.match(by["how-we-charge"]!.paragraphs.join(" "), /Paying is switched off on this server/);
assert.match(
  lokiWriteup({ figures: {}, finance: none, paymentsOpen: true })
    .find((s) => s.id === "how-we-charge")!
    .paragraphs.join(" "),
  /Paying is switched on on this server\./,
);
// Without the model's inputs: said, and every model figure is "not recorded".
assert.match(by.costs!.paragraphs[0]!, /checks have not run here/);
assert.ok(by.costs!.figures.length > 0 && by.costs!.figures.every((f) => f.value === null));
// Every plan and who it is for.
assert.equal(by["who-buys"]!.paragraphs.length, PRICING_PLANS.length);

// With the model: the checks are summed up in a sentence, failures named.
{
  const finance = {
    state: "ready",
    inputs: {} as never,
    model: {
      asOf: "2026-12-01",
      toolsBurn: 100,
      unknownCosts: [],
      units: [{ id: "pro", name: "Pro", contribution: 20, allInPct: 39 }],
    } as never,
    checks: [
      { ok: true, message: "pro: no sale loses money" },
      { ok: false, message: "pro: AI at most 30% of the price (33.6%)" },
    ],
  } as const;
  const out = lokiWriteup({
    figures: deckFigures({ metrics: null, finance: finance as never }),
    finance: finance as never,
    paymentsOpen: false,
  });
  assert.equal(
    out.find((s) => s.id === "costs")!.paragraphs[0],
    "1 of 2 checks of the financial model fail: pro: AI at most 30% of the price (33.6%).",
  );
  assert.ok(
    out
      .find((s) => s.id === "sustainable")!
      .figures.some((f) => f.label === "Pro sales that cover the costs" && f.value === "5"),
  );
}
// A product that gave nothing for a section gets it said, not an empty heading.
assert.deepEqual(
  buildWriteup({
    "charge-for": { paragraphs: [] },
    "how-we-charge": { paragraphs: ["  "] },
    costs: { paragraphs: [] },
    sustainable: { paragraphs: [] },
    "who-buys": { paragraphs: [] },
  }).map((s) => s.paragraphs),
  Array(5).fill(["Not written yet."]),
);
// No figure is typed in the composer: its only digits would be in a sentence.
const source = fs
  .readFileSync("src/lib/admin/business-writeup.ts", "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");
assert.doesNotMatch(
  source.replace(/\$\{[^}]*\}/g, ""),
  /"[^"\n]*\d[^"\n]*"/,
  "no typed number in the write-up's own words",
);
console.log("business-writeup: ok");
