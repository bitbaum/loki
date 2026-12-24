// The two switches, and what Choose answers: it never charges, open or closed.
import assert from "node:assert/strict";
import {
  chooseOutcome,
  cloudPriceWords,
  computeSalesAreOpen,
  LISTING_WHILE_CLOSED,
  marketplaceOpen,
} from "../../src/lib/compute/marketplace-flags";

assert.equal(marketplaceOpen({}), false);
assert.equal(marketplaceOpen({ LOKI_MARKETPLACE_OPEN: "true" }), false);
assert.equal(marketplaceOpen({ LOKI_MARKETPLACE_OPEN: "1" }), true);
assert.equal(computeSalesAreOpen({}), false);
assert.equal(computeSalesAreOpen({ LOKI_COMPUTE_SALES_OPEN: "1" }), true);

for (const outcome of [chooseOutcome(false), chooseOutcome(true), chooseOutcome(true, true)]) {
  assert.equal(outcome.charge, false, "Choose never charges");
  assert.match(outcome.reason, /Nothing was charged/);
}
assert.match(chooseOutcome(false).reason, /Not on sale yet/);
assert.match(chooseOutcome(true).reason, /A person answers/);
assert.match(chooseOutcome(true, true).reason, /already asked/);

const price = { unit: "month", rappen: 4950 } as const;
assert.equal(cloudPriceWords(price, false), "Price not set yet", "closed reads as before");
assert.equal(cloudPriceWords(null, true), "Price on request");
assert.equal(cloudPriceWords(price, true), "CHF 49.50 a month");
assert.match(LISTING_WHILE_CLOSED, /stays a draft/);

console.log("compute-marketplace-flags: ok");
