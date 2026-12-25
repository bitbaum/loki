// More power and Compute marketplace entry: routes, copy, flags, no charge path.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadPriceList, matchLambdaPrice } from "../../src/lib/compute/price-list";

const compute = readFileSync("src/components/redesign/compute/ComputePage.tsx", "utf8");
const more = readFileSync("src/components/redesign/marketplace/MorePowerPage.tsx", "utf8");
const drawer = readFileSync("src/components/redesign/compute/AddMachineDrawer.tsx", "utf8");
const cloud = readFileSync("src/components/redesign/marketplace/CloudTab.tsx", "utf8");
const offer = readFileSync("src/components/redesign/marketplace/OfferTab.tsx", "utf8");
const choose = readFileSync("src/app/api/compute/choose/route.ts", "utf8");
const notify = readFileSync("src/lib/compute/market-notify.ts", "utf8");
const listing = readFileSync("src/app/api/compute/listings/[id]/route.ts", "utf8");
const gate = readFileSync("src/lib/compute/market-gate.ts", "utf8");
const page = readFileSync("src/app/(app)/compute/more/page.tsx", "utf8");

assert.match(compute, /Get more power/);
assert.match(compute, /AddMachineDrawer/);
assert.match(compute, /Could add a GPU/);
assert.match(compute, /PerksSection/);
assert.match(drawer, /The computer in front of you/);
assert.match(drawer, /Connect a server you rent/);
assert.match(drawer, /More power/);
assert.match(drawer, /Add a robot/);
assert.match(more, /Rent elsewhere/);
assert.match(more, /From Loki Cloud/);
assert.match(more, /Offer your machine/);
assert.match(more, /Loki earns nothing|sourceLine/);
assert.match(cloud, /Not on sale yet/);
assert.match(offer, /marketplace\s+is\s+not\s+open\s+yet/);
assert.doesNotMatch(more + offer, /identity checks/, "the old reason is not true any more");
assert.match(more, /state=loading|preview === "loading"/);
assert.match(more, /preview === "error"/);
assert.match(more, /preview === "empty"/);
assert.match(choose, /charged: outcome.charge/);
assert.match(notify, /Someone wants this/);
assert.doesNotMatch(choose, /stripe|chargeCard|paymentIntent/i);
assert.match(listing, /mayTakePart\(userId, "owner"/, "publishing passes the gate");
assert.match(gate, /if \(!marketplaceOpen\(\)\) return/, "and the gate asks the switch first");
assert.match(page, /MorePowerPage/);

const prices = loadPriceList();
assert.equal(
  matchLambdaPrice("NVIDIA A10", prices)?.usd_per_gpu_hour,
  prices.lambda_1x.find((r) => r.name === "NVIDIA A10")?.usd_per_gpu_hour,
);
assert.notEqual(
  matchLambdaPrice("NVIDIA A10", prices)?.name,
  "NVIDIA A100 PCIe",
  "A10 must not match A100",
);

console.log("compute-more-states: ok");
