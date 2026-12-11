// The money model (lib/business/model; redesign PRD 9.2 point 4, R16): the
// ledger, what a sale costs at most, break-even, the what-if, and Finance's
// checks. A fixture product that is not Loki, with sample numbers.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  breakEven,
  buildModel,
  checkModel,
  ledgerCsv,
  monthlyChf,
  whatIf,
  type ModelInputs,
} from "../../src/lib/business/model";

const inputs: ModelInputs = {
  asOf: "2026-12-01",
  fx: { usdChf: 0.8, eurChf: 0.9 },
  rules: { aiCapPct: 0.3, saleCostCeilingPct: 0.55, hostingShareUsers: 20 },
  fee: { pct: 0.03, fixed: 0.3, source: "sample", status: "assumption" },
  hostingCostId: "server",
  costs: [
    {
      id: "server",
      vendor: "Host",
      item: "Server",
      amount: 40,
      currency: "EUR",
      cycle: "monthly",
      status: "fact",
      source: "invoice",
    },
    {
      id: "ai",
      vendor: "Model maker",
      item: "AI plan",
      amount: 100,
      currency: "USD",
      cycle: "monthly",
      status: "fact",
      source: "invoice",
    },
    {
      id: "domain",
      vendor: "Registrar",
      item: "Domain",
      amount: 24,
      currency: "CHF",
      cycle: "yearly",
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
      source: "not asked yet",
    },
  ],
  plans: [
    { id: "solo", name: "Solo", price: 20, periodDays: 30, ai: true, status: "fact" },
    {
      id: "solo_year",
      name: "Solo, a year",
      price: 192,
      periodDays: 365,
      ai: true,
      aiCapChf: 4,
      status: "assumption",
    },
    { id: "own_key", name: "Own key", price: 10, periodDays: 30, ai: false, status: "assumption" },
  ],
};
const model = buildModel(inputs);

// ── The ledger: each line per month in CHF; a yearly one is a twelfth ───────
assert.deepEqual(
  model.ledger.map((l) => [l.id, l.chfMonth]),
  [
    ["server", 36],
    ["ai", 80],
    ["domain", 2],
    // Not known stays not known. It is never 0.
    ["insurance", null],
  ],
);
assert.equal(model.toolsBurn, 118);
assert.deepEqual(model.unknownCosts, ["Insurance"], "what was left out of the burn is named");
assert.equal(monthlyChf({ amount: null, currency: "CHF", cycle: "monthly" }, inputs.fx), null);
assert.equal(model.hostingShare, 1.8, "the server's 36 over 20 paying accounts");

// ── What a sale costs at most ───────────────────────────────────────────────
const unit = Object.fromEntries(model.units.map((u) => [u.id, u]));
// Solo: fee 0.03×20+0.30 = 0.90; AI at the rule's 30% = 6; hosting 1.80.
assert.deepEqual(
  [
    unit.solo!.price30d,
    unit.solo!.fee,
    unit.solo!.aiAtCap,
    unit.solo!.allIn,
    unit.solo!.allInPct,
    unit.solo!.aiPct,
  ],
  [20, 0.9, 6, 8.7, 43.5, 30],
);
assert.ok(Math.abs(unit.solo!.contribution - 13.1) < 1e-9);
assert.equal(unit.solo!.underCeiling, true);
// A year paid at once: a twelfth of the price and of the fee, and its own cap.
assert.deepEqual(
  [unit.solo_year!.price30d, unit.solo_year!.fee, unit.solo_year!.aiAtCap],
  [16, 0.51, 4],
);
// No AI in the plan: none in its cost.
assert.equal(unit.own_key!.aiAtCap, 0);

// ── Break-even, and the what-if ─────────────────────────────────────────────
assert.equal(breakEven(unit.solo!, model.toolsBurn), 10, "118 / 13.10 = 9.01, so ten");
assert.equal(
  breakEven({ contribution: 0 }, 118),
  null,
  "a plan that leaves nothing never breaks even",
);
{
  const w = whatIf(model, { solo: 5, own_key: 2, nobody: 9 }, 500);
  assert.equal(w.customers, 7);
  assert.equal(w.revenue, 120);
  // 5 × 13.10 + 2 × (10 − 0.60) = 84.30
  assert.equal(w.contribution, 84.3);
  assert.equal(w.net, -33.7);
  assert.equal(w.runwayMonths, 14.8, "500 of cash at a loss of 33.70 a month");
  assert.deepEqual(w.leftOut, ["Insurance"]);
  // Cash not known: no runway is shown. No loss: none either.
  assert.equal(whatIf(model, { solo: 5 }).runwayMonths, null);
  assert.equal(whatIf(model, { solo: 50 }, 500).runwayMonths, null);
}

// ── Finance's checks hold on the sample ─────────────────────────────────────
assert.deepEqual(
  checkModel(inputs).filter((c) => !c.ok),
  [],
);
// "No sale loses money" fails when a plan's all-in cost reaches its price.
{
  const cheap = {
    ...inputs,
    plans: [
      {
        id: "loss",
        name: "Loss",
        price: 2,
        periodDays: 30,
        ai: true,
        aiCapChf: 1,
        status: "assumption" as const,
      },
    ],
  };
  const failed = checkModel(cheap)
    .filter((c) => !c.ok)
    .map((c) => c.message);
  assert.ok(
    failed.some((m) => /^loss: no sale loses money/.test(m)),
    failed.join(" | "),
  );
  assert.ok(failed.some((m) => /^loss: AI at most 30% of the price/.test(m)));
}
// A cost given as 0 where it is not known is caught.
{
  const zeroed = {
    ...inputs,
    costs: inputs.costs.map((c) => (c.id === "insurance" ? { ...c, amount: 0 } : c)),
  };
  assert.ok(
    checkModel(zeroed).some(
      (c) => !c.ok && /marked unknown exactly when it has no amount/.test(c.message),
    ),
  );
}

// ── The download: an unknown amount is an empty cell, not 0 ─────────────────
const csv = ledgerCsv(model).trim().split("\n");
assert.equal(csv[0], "id,vendor,item,amount,currency,cycle,chf_per_month,status,source");
assert.equal(csv[4], "insurance,?,Insurance,,CHF,yearly,,unknown,not asked yet");

// ── Reusable: nothing in the module is the product's ────────────────────────
for (const file of fs.readdirSync("src/lib/business")) {
  const source = fs.readFileSync(`src/lib/business/${file}`, "utf8");
  const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]!);
  assert.deepEqual(
    imports.filter((i) => !i.startsWith("./")),
    [],
    `src/lib/business/${file} imports only from its own folder`,
  );
  assert.doesNotMatch(
    source.replace(/\/\*[\s\S]*?\*\//g, ""),
    /\bLoki\b/,
    `${file} names no product`,
  );
}
console.log("business-model: ok");
