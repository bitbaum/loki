/**
 * The money model against Finance's own (redesign PRD R16: "the TypeScript
 * port reproduces check.py's invariants and gen.py's outputs on the same
 * inputs.yaml within rounding").
 *
 * Finance's scripts and their inputs are the owner's and are in no
 * repository. Where they are on this machine (FINANCE_MODEL_DIR, a folder
 * with gen.py and inputs.yaml) this runs gen.py on its inputs and the port on
 * the same inputs and compares every line and every plan. Without them it
 * skips: nothing of theirs is copied here to make it run.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { breakEven, buildModel, checkModel, type ModelInputs } from "../../src/lib/business/model";

const dir = process.env.FINANCE_MODEL_DIR;
if (
  !dir ||
  !fs.existsSync(path.join(dir, "gen.py")) ||
  !fs.existsSync(path.join(dir, "inputs.yaml"))
) {
  console.log(
    "business-model-parity: SKIP — needs FINANCE_MODEL_DIR with Finance's gen.py and inputs.yaml.",
  );
  process.exit(0);
}

type Dict = Record<string, never>;
let dump: { inp: Dict; m: Dict };
try {
  dump = JSON.parse(
    execFileSync(
      "python3",
      [
        "-I",
        "-c",
        "import sys,json; sys.path.insert(0, sys.argv[1]); import gen; inp=gen.load(); print(json.dumps({'inp': inp, 'm': gen.build(inp)}, default=str))",
        dir,
      ],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    ),
  );
} catch (e) {
  console.log(
    `business-model-parity: SKIP — Finance's gen.py did not run here (${String(e).split("\n")[0]}).`,
  );
  process.exit(0);
}
const inp = dump.inp as never as {
  as_of: string;
  fx: { usd_chf: number; eur_chf: number };
  rules: { ai_cap_pct: number; sale_cost_ceiling_pct: number; hosting_share_users: number };
  payment_fees: Record<string, { pct: number; fixed: number; source: string; status: string }> & {
    default: string;
  };
  costs: Array<Record<string, never>>;
  plans: Array<Record<string, never>>;
};
const m = dump.m as never as {
  tools_burn: number;
  hosting_share: number;
  ledger: Array<{ id: string; chf_month: number | null }>;
  units: Array<Record<string, number | string | boolean | null>>;
  breakeven: Array<Record<string, number | string>>;
};
const fee = inp.payment_fees[inp.payment_fees.default]!;
const inputs: ModelInputs = {
  asOf: String(inp.as_of),
  fx: { usdChf: inp.fx.usd_chf, eurChf: inp.fx.eur_chf },
  rules: {
    aiCapPct: inp.rules.ai_cap_pct,
    saleCostCeilingPct: inp.rules.sale_cost_ceiling_pct,
    hostingShareUsers: inp.rules.hosting_share_users,
  },
  fee: { pct: fee.pct, fixed: fee.fixed, source: fee.source, status: fee.status as never },
  hostingCostId: "hetzner_bitbaum",
  costs: inp.costs.map((c: Record<string, never>) => ({
    id: c.id,
    vendor: c.vendor,
    item: c.item,
    amount: c.amount,
    currency: c.currency,
    cycle: c.cycle,
    status: c.status,
    source: c.source,
  })),
  plans: inp.plans.map((p: Record<string, never>) => ({
    id: p.id,
    name: p.name,
    price: p.price,
    periodDays: p.period_days,
    ai: p.ai,
    aiCapChf: p.ai_cap_chf ?? null,
    status: p.status,
  })),
};
const mine = buildModel(inputs);
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) <= 0.011, `${what}: ${a} here, ${b} in Finance's model`);

// Every cost line, and the burn.
assert.equal(mine.ledger.length, m.ledger.length);
for (const [i, line] of m.ledger.entries()) {
  const here = mine.ledger[i]!;
  assert.equal(here.id, line.id);
  if (line.chf_month === null)
    assert.equal(here.chfMonth, null, `${line.id}: unknown stays unknown`);
  else near(here.chfMonth!, line.chf_month, `${line.id} per month`);
}
near(mine.toolsBurn, m.tools_burn, "the burn");
near(mine.hostingShare, m.hosting_share, "the hosting share");

// Every plan, every figure.
assert.equal(mine.units.length, m.units.length);
for (const [i, u] of m.units.entries()) {
  const here = mine.units[i]!;
  assert.equal(here.id, u.id);
  near(here.price30d, u.price_30d as number, `${u.id} price per 30 days`);
  near(here.fee, u.fee as number, `${u.id} fee`);
  near(here.aiAtCap, u.ai_at_cap as number, `${u.id} AI at its cap`);
  near(here.allIn, u.all_in as number, `${u.id} all-in`);
  assert.ok(Math.abs(here.allInPct - (u.all_in_pct as number)) <= 0.11, `${u.id} all-in share`);
  assert.ok(Math.abs(here.aiPct - (u.ai_pct as number)) <= 0.11, `${u.id} AI share`);
  near(here.contribution, u.contribution as number, `${u.id} contribution`);
  assert.equal(here.underCeiling, u.under_ceiling, `${u.id} under the ceiling`);
}

// Break-even on the tools burn, per plan.
const tools = m.breakeven.find((row) => row.form === "tools")!;
for (const unit of mine.units)
  assert.equal(
    breakEven(unit, m.tools_burn),
    tools[unit.id],
    `${unit.id}: sales to cover the tools burn`,
  );

// Finance's invariants hold for these inputs in both.
assert.deepEqual(
  checkModel(inputs, mine)
    .filter((c) => !c.ok)
    .map((c) => c.message),
  [],
);
console.log(
  `business-model-parity: ok (${mine.ledger.length} cost lines, ${mine.units.length} plans, the burn and break-even match Finance's model)`,
);
