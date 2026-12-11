// Loki's presentations (config/presentations, lib/business/deck,
// lib/admin/deck-figures; redesign PRD 9.2 point 5): words from the site's
// own copy, numbers only from their sources.
import assert from "node:assert/strict";
import fs from "node:fs";
import { PRESENTATIONS, presentation } from "../../src/config/presentations";
import { deckLine, missingFigures, resolveDeck, typedNumbers } from "../../src/lib/business/deck";
import { deckFigures } from "../../src/lib/admin/deck-figures";
import { PRICING_PLANS } from "../../src/config/plans";

// The two decks the PRD names.
assert.deepEqual(
  PRESENTATIONS.map((d) => [d.slug, d.audience, d.status]),
  [
    ["investors", "investors", "draft"],
    ["studios", "customers", "draft"],
  ],
);
assert.equal(presentation("investors")?.slides.length, 9);
assert.equal(presentation("nothing"), null);
assert.equal(deckLine(presentation("investors")!), "Investors · draft · 9 slides");

// ── No number is typed into a slide ─────────────────────────────────────────
for (const deck of PRESENTATIONS)
  assert.deepEqual(
    typedNumbers(deck),
    [],
    `${deck.slug}: a digit in a slide's words is a typed number`,
  );
// The rule does catch one.
assert.equal(
  typedNumbers({ ...PRESENTATIONS[0]!, slides: [{ title: "We have 19 users" }] }).length,
  1,
);

// ── Every figure a deck names has a source that supplies it ─────────────────
const notSet = deckFigures({ metrics: null, finance: { state: "not-set" } });
for (const deck of PRESENTATIONS) assert.deepEqual(missingFigures(deck, notSet), [], deck.slug);

// With nothing loaded: prices are still known (they are the app's own), and
// what could not be read says so. Nothing is zero.
{
  const deck = resolveDeck(presentation("investors")!, notSet);
  const figures = Object.fromEntries(
    deck.slides.flatMap((s) => s.figures).map((f) => [f.label, f]),
  );
  const personal = PRICING_PLANS.find((p) => p.key === "personal")!;
  assert.equal(
    figures.Personal!.value,
    `CHF ${personal.priceMonthly} a month`,
    "the price on Pricing, not typed",
  );
  assert.equal(figures.Personal!.href, "/pricing");
  assert.equal(figures["Known costs a month"]!.value, null);
  assert.match(figures["Known costs a month"]!.source, /inputs are not on this server/);
  for (const f of Object.values(figures)) assert.notEqual(f.value, "0");
}

// With the model and the metrics: figures carry their readings and sources.
{
  const figures = deckFigures({
    metrics: {
      users: { active_30d: 7, signups: 2 },
      revenue: { customers_by_plan: { personal: 1 }, mrr_gross: 15 },
    } as never,
    finance: {
      state: "ready",
      inputs: {} as never,
      checks: [],
      model: {
        asOf: "2026-12-01",
        toolsBurn: 100,
        unknownCosts: ["Insurance"],
        units: [
          { id: "personal", name: "Personal", contribution: 9.5, allInPct: 40.3 },
          { id: "pro", name: "Pro", contribution: 0, allInPct: 39.1 },
        ],
      } as never,
    },
  });
  assert.equal(figures["costs.monthly"]!.value, "CHF 100.00");
  assert.match(
    figures["costs.monthly"]!.source,
    /as of 2026-12-01\. Left out, not known: Insurance\./,
  );
  assert.equal(figures["breakeven.personal"]!.value, "11");
  assert.equal(
    figures["breakeven.pro"]!.value,
    null,
    "a plan that leaves nothing has no break-even, not 0",
  );
  assert.equal(figures["sale.costs.most"]!.value, "40.3% of its price");
  assert.equal(figures["accounts.active"]!.value, "7");
  assert.equal(figures["accounts.paying"]!.value, "1");
}

// ── Reusable: the deck's rules and its viewer know no product ───────────────
const viewer = fs.readFileSync("src/components/business/Deck.tsx", "utf8");
assert.doesNotMatch(
  viewer,
  /@\/config\/|@\/lib\/admin|Loki/,
  "the viewer is given its deck and its product's name",
);
console.log("presentations: ok");
