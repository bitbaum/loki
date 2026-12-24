// Choose never charges. A listing never goes live while the marketplace flag is off.
import assert from "node:assert/strict";
import {
  chooseOutcome,
  computeSalesAreOpen,
  listingBlockedCopy,
  listingStateAfterSave,
  marketplaceOpen,
} from "../../src/lib/compute/marketplace-flags";

assert.equal(marketplaceOpen({}), false);
assert.equal(marketplaceOpen({ LOKI_MARKETPLACE_OPEN: "true" }), false);
assert.equal(marketplaceOpen({ LOKI_MARKETPLACE_OPEN: "1" }), true);
assert.equal(computeSalesAreOpen({}), false);
assert.equal(computeSalesAreOpen({ LOKI_COMPUTE_SALES_OPEN: "1" }), true);

const closed = chooseOutcome(false, null);
assert.equal(closed.charge, false);
assert.equal(closed.inbox, true);
assert.match(closed.reason, /Nothing was charged/);

const openNoPrice = chooseOutcome(true, null);
assert.equal(openNoPrice.charge, false);
assert.match(openNoPrice.reason, /Price not set yet/);

const openPriced = chooseOutcome(true, 12);
assert.equal(openPriced.charge, false, "Choose never charges");

assert.equal(listingStateAfterSave(false, "live"), "draft");
assert.equal(listingStateAfterSave(false, "paused"), "draft");
assert.equal(listingStateAfterSave(true, "live"), "live");
assert.match(listingBlockedCopy(), /payments/);
assert.match(listingBlockedCopy(), /identity checks/);
assert.match(listingBlockedCopy(), /payments, identity checks and terms exist/);

console.log("compute-marketplace-flags: ok");
