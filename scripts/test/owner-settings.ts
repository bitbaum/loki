/** R16, R16.2: the owner's switch and prices, what wins, and what may be saved. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BUILT_PRICE,
  PRICING_COMPARISON,
  PRICING_PLANS,
  pricingBillingNote,
  saidToday,
} from "../../src/config/plans";
import { previewPlanChange, refusal } from "../../src/lib/admin/plan-change";
import { lokiPlans, type LoadedBusinessModel } from "../../src/lib/admin/business-model";
import { deckFigures } from "../../src/lib/admin/deck-figures";
import { ownerChangeWords } from "../../src/lib/admin/owner-change-words";
import { signupsOpen } from "../../src/lib/auth/signup-gate";
import { buildModel, checkModel, type ModelInputs } from "../../src/lib/business/model";
import { holdOwnerSettings } from "../../src/lib/owner-settings/live";
import { PLAN_LIMITS, planEngineUsd } from "../../src/lib/plan";
import { aiTimeCannotBeGiven } from "../../src/lib/plan-engine/key-var";

const OPEN = { LOKI_SIGNUPS_OPEN: "true" } as unknown as NodeJS.ProcessEnv;
const SHUT = {} as NodeJS.ProcessEnv;

// ── The sign-ups switch ──
holdOwnerSettings({ signups: null, plans: {} });
assert.equal(signupsOpen(OPEN), true, "no choice made: the server's setting stands");
assert.equal(signupsOpen(SHUT), false);
holdOwnerSettings({ signups: false, plans: {} });
assert.equal(signupsOpen(OPEN), false, "paused by the owner wins");
holdOwnerSettings({ signups: true, plans: {} });
assert.equal(signupsOpen(SHUT), true, "opened by the owner wins");
holdOwnerSettings({ signups: "unreadable", plans: {} });
assert.equal(signupsOpen(OPEN), false, "nobody can say: paused");
holdOwnerSettings(null);
const env = process.env as Record<string, string | undefined>;
const was = env.NODE_ENV;
env.NODE_ENV = "production";
assert.equal(signupsOpen(OPEN), false, "a running server that has not read the choice is paused");
if (was === undefined) delete env.NODE_ENV;
else env.NODE_ENV = was;

// ── Same numbers everywhere, before and after a change ──
const fx = { usdChf: 1, eurChf: 1 };
function sameNumbers(plan: "personal" | "pro" | "team", price: number, usd: number) {
  const shown = PRICING_PLANS.find((p) => p.key === plan)!;
  assert.equal(shown.priceMonthly, price, `${plan}: Pricing`);
  assert.equal(planEngineUsd(plan), usd, `${plan}: what a pass grants`);
  assert.equal(PRICING_COMPARISON[0]!.values[plan], `$${usd}`, `${plan}: the table`);
  const modelled = lokiPlans(fx).find((p) => p.id === plan)!;
  assert.equal(modelled.price, price, `${plan}: the financial model`);
  const deck = deckFigures({ metrics: null, finance: { state: "not-set" } });
  assert.match(deck[`price.${plan}`]!.value!, new RegExp(`CHF ${price} a month`));
  assert.match(deck[`ai.${plan}`]!.value!, new RegExp(`USD ${usd} `));
}
for (const plan of ["personal", "pro", "team"] as const)
  sameNumbers(plan, BUILT_PRICE[plan], PLAN_LIMITS.engineUsdPerPass[plan]);
holdOwnerSettings({ signups: null, plans: { pro: { priceMonthly: 77, engineUsd: 11 } } });
sameNumbers("pro", 77, 11);
sameNumbers("team", BUILT_PRICE.team, PLAN_LIMITS.engineUsdPerPass.team);
holdOwnerSettings({ signups: null, plans: { pro: { priceMonthly: null, engineUsd: null } } });
sameNumbers("pro", BUILT_PRICE.pro, PLAN_LIMITS.engineUsdPerPass.pro);
holdOwnerSettings(null);

// ── What may be saved ──
const model = (trial: { plan: "pro"; priceMonthly: number; engineUsd: number }) => {
  const inputs: ModelInputs = {
    asOf: "2026-01-01",
    fx,
    rules: { aiCapPct: 0.5, saleCostCeilingPct: 0.6, hostingShareUsers: 10 },
    fee: { pct: 0, fixed: 0, source: "invented", status: "assumption" },
    hostingCostId: null,
    costs: [],
    plans: lokiPlans(fx, trial),
  };
  const built = buildModel(inputs);
  return {
    state: "ready",
    inputs,
    model: built,
    checks: checkModel(inputs, built),
  } as LoadedBusinessModel;
};
const tryIt = (priceMonthly: number, engineUsd: number, onSale = false) => {
  const trial = { plan: "pro" as const, priceMonthly, engineUsd };
  return previewPlanChange({ trial, priceNow: BUILT_PRICE.pro, finance: model(trial), onSale });
};
const good = tryIt(100, 10);
assert.equal(refusal(good, {}), null);
assert.equal(good.figures!.cost, 10.55);
assert.equal(good.figures!.left, 89.45);
const loss = tryIt(10, 20);
assert.match(refusal(loss, {})!, /lose money/);
assert.equal(refusal(loss, { loss: true }), null);
assert.ok(loss.failing.includes("A sale would cost more than it brings in."));
assert.match(refusal(tryIt(100, 10, true), {})!, /OrangeCat/);
assert.equal(refusal(tryIt(BUILT_PRICE.pro, 10, true), {}), null, "the price did not change");
const blind = previewPlanChange({
  trial: { plan: "pro", priceMonthly: 100, engineUsd: 10 },
  priceNow: 100,
  finance: { state: "not-set" },
  onSale: false,
});
assert.equal(blind.figures, null, "no figure is made up");
assert.match(refusal(blind, {})!, /cannot be worked out/);

// ── The record ──
assert.equal(
  ownerChangeWords({
    action: "plan",
    meta: {
      plan: "pro",
      from: { priceMonthly: 1, engineUsd: 2 },
      to: { priceMonthly: 3, engineUsd: 2 },
    },
  }),
  "Pro: price from CHF 1 to CHF 3.",
);
assert.match(
  ownerChangeWords({ action: "signups", meta: { from: "paused", to: "open" } }),
  /opened/,
);

// The change and its record are one write, and it ships with no row.
const queries = readFileSync("src/db/queries/owner-settings.ts", "utf8");
assert.equal(queries.match(/db\.transaction/g)?.length, 2);
assert.doesNotMatch(readFileSync("drizzle/0167_owner_settings.sql", "utf8"), /insert/i);
for (const route of ["switches", "plans"]) {
  const src = readFileSync(`src/app/api/admin/${route}/route.ts`, "utf8");
  assert.match(src, /getPersonSessionUserId\(\)/);
  assert.match(src, /isOperatorId\(userId\)/);
}
// Read before the first request.
assert.match(readFileSync("src/instrumentation.ts", "utf8"), /await startOwnerSettings\(\)/);
// On sale with no key to give the AI time: no plan promises any, on any page.
holdOwnerSettings({ signups: true, plans: {}, noAiTime: true });
assert.equal(planEngineUsd("personal"), 0);
assert.ok(!PRICING_PLANS.some((p) => p.highlights.join(" ").includes("Sonnet")));
// A plan's builds run on that time: without it, none is promised (24 Dec 2026).
assert.ok(!PRICING_PLANS.some((p) => /on Loki's AI/.test(p.highlights.join(" "))));
assert.ok(!PRICING_COMPARISON.filter(saidToday).some((r) => /Builds on Loki/.test(r.label)));
assert.doesNotMatch(pricingBillingNote(true), /Loki's AI/);
assert.ok(!PRICING_COMPARISON.filter(saidToday).some((r) => r.aiTime));
holdOwnerSettings(null);
assert.ok(planEngineUsd("personal") > 0 && PRICING_COMPARISON.every(saidToday));
assert.equal(aiTimeCannotBeGiven({ LOKI_PAYMENTS_OPEN: "1" } as never), true);
assert.equal(aiTimeCannotBeGiven({} as never), false, "closed: the plan is described in full");

console.log("owner-settings: ok");
