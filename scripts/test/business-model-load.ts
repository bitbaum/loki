// Loki's money model as Business loads it (lib/admin/business-model,
// lib/business/finance-inputs; redesign PRD 9.2, R16): from Finance's file on
// the server, or said to be absent. Never a figure from nothing.
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadBusinessModel, lokiPlans } from "../../src/lib/admin/business-model";
import { BUSINESS_MODEL } from "../../src/config/business/model";
import { PRICING_PLANS } from "../../src/config/plans";
import { planEngineUsd } from "../../src/lib/plan";
import { fromFinanceInputs } from "../../src/lib/business/finance-inputs";

// Finance's shape, with sample numbers (two products in one file).
const file = {
  as_of: "2026-12-01",
  fx: { usd_chf: 0.8, eur_chf: 0.9 },
  rules: { ai_cap_pct: 0.3, sale_cost_ceiling_pct: 0.55, hosting_share_users: 20 },
  payment_fees: {
    default: "card",
    card: { pct: 0.03, fixed: 0.3, source: "price list", status: "fact" },
  },
  costs: [
    {
      id: "hetzner_bitbaum",
      vendor: "Host",
      item: "Server",
      amount: 40,
      currency: "EUR",
      cycle: "monthly",
      status: "fact",
      source: "invoice",
    },
    {
      id: "insurance",
      vendor: "?",
      item: "Insurance",
      amount: null,
      currency: "CHF",
      cycle: "yearly",
      status: "unknown",
      source: "not asked",
    },
  ],
  plans: [
    {
      id: "other_30",
      app: "other",
      name: "Other",
      price: 9,
      period_days: 30,
      ai: true,
      status: "assumption",
    },
    {
      id: "loki_solo",
      app: "loki",
      name: "Solo",
      price: 15,
      period_days: 30,
      ai: true,
      status: "fact",
    },
  ],
};
const env = { LOKI_BUSINESS_INPUTS_FILE: "/srv/inputs.json" };
const reads = (content: string) => () => content;

// ── No file named: said so, no figure ───────────────────────────────────────
assert.deepEqual(loadBusinessModel({}), { state: "not-set" });
assert.deepEqual(loadBusinessModel({ LOKI_BUSINESS_INPUTS_FILE: "  " }), { state: "not-set" });

// ── The file: this product's plans only, the checks run ─────────────────────
{
  const loaded = loadBusinessModel(env, reads(JSON.stringify(file)));
  assert.equal(loaded.state, "ready");
  if (loaded.state !== "ready") throw new Error("unreachable");
  // The plans are the app's own, not the file's list (one connected source).
  assert.deepEqual(
    loaded.model.units.map((u) => u.id),
    ["personal", "pro", "team"],
    "the plans Pricing sells, and no plan from Finance's file",
  );
  assert.equal(loaded.model.toolsBurn, 36);
  assert.deepEqual(loaded.model.unknownCosts, ["Insurance"]);
  assert.ok(loaded.checks.length > 0);
}

// ── One source: what Pricing shows is what the model reads (PRD 9.4 point 2) ─
{
  const fx = { usdChf: 0.8, eurChf: 0.9 };
  const plans = lokiPlans(fx);
  const paid = PRICING_PLANS.filter((p) => (p.priceMonthly ?? 0) > 0);
  assert.equal(plans.length, paid.length, "every plan with a price, and Free is not a sale");
  for (const plan of plans) {
    const shown = paid.find((p) => p.key === plan.id)!;
    assert.equal(plan.price, shown.priceMonthly, `${plan.id}: the price on Pricing`);
    assert.equal(plan.name, shown.name);
    // The AI a pass includes, at what it costs: its USD, the credit fee, in CHF.
    const usd = planEngineUsd(shown.key);
    assert.ok(usd > 0);
    assert.ok(
      Math.abs(plan.aiCapChf! - usd * (1 + BUSINESS_MODEL.aiCreditFeePct) * fx.usdChf) < 1e-9,
      `${plan.id}: the included AI of lib/plan.ts`,
    );
  }
  // A changed rate changes the cost of the AI, not the price.
  assert.ok(lokiPlans({ usdChf: 1, eurChf: 1 })[0]!.aiCapChf! > plans[0]!.aiCapChf!);
  assert.equal(lokiPlans({ usdChf: 1, eurChf: 1 })[0]!.price, plans[0]!.price);
}

// ── A file that cannot be used: said in words, and the path is not shown ────
{
  const broken = loadBusinessModel(env, reads("not json"));
  assert.deepEqual(broken, {
    state: "unusable",
    why: "The inputs file could not be read as JSON.",
  });
  const gone = loadBusinessModel(env, () => {
    throw new Error("ENOENT /srv/inputs.json");
  });
  assert.equal(gone.state, "unusable");
  assert.ok(
    gone.state === "unusable" && !gone.why.includes("/srv"),
    "the server's path is not put on a page",
  );
}
// Each thing a file can lack is named; nothing is filled in.
const bad = (change: (f: Record<string, unknown>) => void) => {
  const copy = JSON.parse(JSON.stringify(file)) as Record<string, unknown>;
  change(copy);
  const out = fromFinanceInputs(copy, { app: "loki", hostingCostId: "hetzner_bitbaum" });
  return "error" in out ? out.error : "accepted";
};
assert.match(
  bad((f) => delete f.fx),
  /fx\.usd_chf/,
);
assert.match(
  bad((f) => ((f.rules as Record<string, unknown>).hosting_share_users = 0)),
  /rules\./,
);
assert.match(
  bad((f) => ((f.payment_fees as Record<string, unknown>).default = "none")),
  /payment_fees/,
);
assert.match(
  bad((f) => ((f.costs as Array<Record<string, unknown>>)[0]!.amount = "40")),
  /neither a number nor null/,
);
assert.match(
  bad((f) => ((f.costs as Array<Record<string, unknown>>)[0]!.id = "renamed")),
  /hosting line "hetzner_bitbaum"/,
);
assert.match(
  bad((f) => ((f.plans as Array<Record<string, unknown>>)[1]!.app = "other")),
  /no plan for "loki"/,
);
assert.match(
  bad((f) => delete (f.plans as Array<Record<string, unknown>>)[1]!.price),
  /lacks an id, a price/,
);
assert.equal(
  bad(() => {}),
  "accepted",
);
// A product that brings its own plans does not read the file's.
{
  const own = fromFinanceInputs(
    { ...file, plans: ["not", "plans"] },
    {
      app: null,
      hostingCostId: "hetzner_bitbaum",
      plans: () => [{ id: "a", name: "A", price: 5, periodDays: 30, ai: false, status: "fact" }],
    },
  );
  assert.ok("inputs" in own && own.inputs.plans.length === 1);
}

// ── Nothing of the company's is in the repository ───────────────────────────
const config = fs.readFileSync("src/config/business/model.ts", "utf8");
// One number is there, a vendor's public fee. No cost, salary or price of the company's.
assert.deepEqual(config.replace(/\/\*[\s\S]*?\*\//g, "").match(/\d+(?:\.\d+)?/g), ["0.055"]);
// The download and the page are the owner's only.
const route = fs.readFileSync("src/app/api/admin/business-model/route.ts", "utf8");
assert.match(route, /if \(!userId \|\| !isOperatorId\(userId\)\) return notFound\(\);/);
const page = fs.readFileSync("src/app/(app)/admin/[[...screen]]/page.tsx", "utf8");
assert.ok(
  page.indexOf("if (!lokiBusiness.mayOpen(viewer)) notFound();") <
    page.indexOf("lokiBusiness.finance()") &&
    page.includes("if (!lokiBusiness.mayOpen(viewer)) notFound();"),
  "the owner is checked before anything is read",
);
console.log("business-model-load: ok");
