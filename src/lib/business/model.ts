/**
 * The money model for a product's Business area (redesign PRD 9.2 point 4,
 * 9.3; items R16, R16.1): the cost ledger, what each plan costs to serve at
 * most, what it takes to break even, and the checks that run on every
 * change.
 *
 * It is Finance's model (`gen.py` and `check.py` in the economics package),
 * the part every product shares, written again in TypeScript. A parity test
 * runs both on the same inputs (scripts/test/business-model-parity.ts).
 *
 * Reusable: nothing here is Loki's. A product hands in its plans, costs and
 * rules through `ModelInputs`; no import from the product, no file read, no
 * clock. Pure.
 *
 * Two rules it never bends (Finance's own): a cost that is not known stays
 * null and is left out of every total, with a note that it was left out;
 * and null is never zero.
 */

export type Status = "fact" | "assumption" | "unknown";
export type Currency = "CHF" | "USD" | "EUR";

export type CostLine = {
  id: string;
  vendor: string;
  item: string;
  /** Null when not known. */
  amount: number | null;
  currency: Currency;
  cycle: "monthly" | "yearly";
  status: Status;
  source: string;
  note?: string;
};

export type PlanInput = {
  id: string;
  name: string;
  /** What is paid per period, in CHF. */
  price: number;
  periodDays: number;
  /** The plan includes AI the product pays for. */
  ai: boolean;
  /** A hard cap in CHF per 30 days; null: the rule's share of the price. */
  aiCapChf?: number | null;
  status: Status;
  source?: string;
};

export type ModelInputs = {
  asOf: string;
  fx: { usdChf: number; eurChf: number };
  rules: {
    /** AI may cost at most this share of a plan's price (0.3). */
    aiCapPct: number;
    /** Serving a sale may cost at most this share of its price (0.55). */
    saleCostCeilingPct: number;
    /** The hosting bill is spread over this many paying accounts. */
    hostingShareUsers: number;
  };
  /** The payment fee: a share of the price plus a fixed amount, per payment. */
  fee: { pct: number; fixed: number; source: string; status: Status };
  /** The cost line that is the hosting bill; null when hosting is not a line. */
  hostingCostId: string | null;
  costs: CostLine[];
  plans: PlanInput[];
};

export type LedgerLine = CostLine & { chfMonth: number | null };

export type Unit = {
  id: string;
  name: string;
  price: number;
  /** The price per 30 days. */
  price30d: number;
  fee: number;
  aiAtCap: number;
  hostingShare: number;
  /** What serving one sale costs at most: fee, AI at its cap, hosting share. */
  allIn: number;
  allInPct: number;
  aiPct: number;
  /** What one sale leaves toward the monthly costs: price less fee and AI. */
  contribution: number;
  underCeiling: boolean;
  status: Status;
};

export type Model = {
  asOf: string;
  ledger: LedgerLine[];
  /** The known monthly costs, in CHF. Unknown lines are not in it. */
  toolsBurn: number;
  /** The lines left out of the burn because their amount is not known. */
  unknownCosts: string[];
  hostingMonth: number | null;
  hostingShare: number;
  units: Unit[];
};

const RATE = (fx: ModelInputs["fx"]): Record<Currency, number> => ({
  CHF: 1,
  USD: fx.usdChf,
  EUR: fx.eurChf,
});

export function toChf(amount: number | null, currency: Currency, fx: ModelInputs["fx"]) {
  return amount === null ? null : amount * RATE(fx)[currency];
}

/** A cost per month in CHF; a yearly one is a twelfth. Null stays null. */
export function monthlyChf(
  cost: Pick<CostLine, "amount" | "currency" | "cycle">,
  fx: ModelInputs["fx"],
): number | null {
  const chf = toChf(cost.amount, cost.currency, fx);
  if (chf === null) return null;
  return cost.cycle === "yearly" ? chf / 12 : chf;
}

/** Rounded for showing. Sums are made from the exact values, as Finance's are. */
export const round = (x: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round((x + Number.EPSILON) * f) / f;
};

export function buildModel(inputs: ModelInputs): Model {
  const { fx, rules, fee } = inputs;
  const ledger: LedgerLine[] = inputs.costs.map((c) => {
    const m = monthlyChf(c, fx);
    return { ...c, chfMonth: m === null ? null : round(m) };
  });
  // The burn is the sum of the lines as shown (Finance adds the rounded lines).
  const toolsBurn = ledger.reduce((sum, l) => sum + (l.chfMonth ?? 0), 0);
  const hosting = inputs.hostingCostId
    ? (ledger.find((l) => l.id === inputs.hostingCostId)?.chfMonth ?? null)
    : null;
  const hostingShare = hosting === null ? 0 : hosting / rules.hostingShareUsers;

  const units: Unit[] = inputs.plans.map((p) => {
    const yearly = p.periodDays === 365;
    const per30 = yearly
      ? p.price / 12
      : p.periodDays === 30
        ? p.price
        : (p.price * 30) / p.periodDays;
    const perPayment = fee.pct * p.price + fee.fixed;
    const planFee = yearly ? perPayment / 12 : perPayment;
    const ai = p.ai ? (p.aiCapChf ?? per30 * rules.aiCapPct) : 0;
    const allIn = planFee + ai + hostingShare;
    return {
      id: p.id,
      name: p.name,
      price: p.price,
      price30d: round(per30),
      fee: round(planFee),
      aiAtCap: round(ai),
      hostingShare: round(hostingShare),
      allIn: round(allIn),
      allInPct: per30 > 0 ? round((allIn / per30) * 100, 1) : 0,
      aiPct: per30 > 0 ? round((ai / per30) * 100, 1) : 0,
      contribution: per30 - planFee - ai,
      underCeiling: allIn <= rules.saleCostCeilingPct * per30,
      status: p.status,
    };
  });

  return {
    asOf: inputs.asOf,
    ledger,
    toolsBurn: round(toolsBurn),
    unknownCosts: ledger.filter((l) => l.chfMonth === null).map((l) => l.item),
    hostingMonth: hosting,
    hostingShare: round(hostingShare),
    units,
  };
}

/**
 * How many sales of one plan cover a monthly burn. Null when a sale of that
 * plan leaves nothing (it could never break even).
 */
export function breakEven(unit: Pick<Unit, "contribution">, burn: number): number | null {
  if (unit.contribution <= 0) return null;
  return Math.ceil(burn / unit.contribution - 1e-9);
}

export type WhatIf = {
  customers: number;
  revenue: number;
  /** What those sales cost at most to serve: fees and AI at its cap. */
  costOfSales: number;
  contribution: number;
  burn: number;
  /** What is left each month after the known costs; negative is a loss. */
  net: number;
  /** Months of cash left at this loss; null when cash is not known or there is no loss. */
  runwayMonths: number | null;
  /** Costs not known are not in the burn; said wherever the result is shown. */
  leftOut: string[];
};

/** "What if this many customers were on each plan": the Business page's sliders. */
export function whatIf(
  model: Model,
  customersByPlan: Readonly<Record<string, number>>,
  cashChf: number | null = null,
): WhatIf {
  let customers = 0;
  let revenue = 0;
  let contribution = 0;
  for (const unit of model.units) {
    const n = Math.max(0, Math.floor(customersByPlan[unit.id] ?? 0));
    customers += n;
    revenue += n * unit.price30d;
    contribution += n * unit.contribution;
  }
  const net = contribution - model.toolsBurn;
  return {
    customers,
    revenue: round(revenue),
    costOfSales: round(revenue - contribution),
    contribution: round(contribution),
    burn: model.toolsBurn,
    net: round(net),
    runwayMonths: cashChf !== null && net < 0 ? round(cashChf / -net, 1) : null,
    leftOut: model.unknownCosts,
  };
}

export type Check = { ok: boolean; message: string };

/**
 * Finance's invariants (`check.py`), run on every change. A failing check
 * fails the test suite: no plan may be sold at a loss.
 */
export function checkModel(inputs: ModelInputs, model: Model = buildModel(inputs)): Check[] {
  const checks: Check[] = [];
  const add = (ok: boolean, message: string) => checks.push({ ok, message });
  for (const u of model.units) {
    add(
      u.allIn < u.price30d || u.price30d === 0,
      `${u.id}: no sale loses money (all-in ${u.allIn} under the price ${u.price30d})`,
    );
    add(
      u.aiPct <= inputs.rules.aiCapPct * 100 + 1e-9,
      `${u.id}: AI at most ${inputs.rules.aiCapPct * 100}% of the price (${u.aiPct}%)`,
    );
    add(
      u.underCeiling || u.price30d === 0,
      `${u.id}: serving a sale costs at most ${inputs.rules.saleCostCeilingPct * 100}% of its price (${u.allInPct}%)`,
    );
  }
  // The burn, added up again from the inputs alone.
  const again = inputs.costs.reduce((sum, c) => sum + (monthlyChf(c, inputs.fx) ?? 0), 0);
  add(
    Math.abs(again - model.toolsBurn) < 0.01 * Math.max(1, inputs.costs.length),
    `the burn ${model.toolsBurn} adds up from the cost lines`,
  );
  add(
    model.ledger.every((l) => (l.amount === null) === (l.chfMonth === null)),
    "a cost that is not known stays unknown: never zero",
  );
  add(
    inputs.costs.every((c) => (c.status === "unknown") === (c.amount === null)),
    "a cost is marked unknown exactly when it has no amount",
  );
  return checks;
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The cost ledger as CSV, for the download. An unknown amount is an empty cell, not 0. */
export function ledgerCsv(model: Model): string {
  const rows: Array<Array<string | number | null>> = [
    ["id", "vendor", "item", "amount", "currency", "cycle", "chf_per_month", "status", "source"],
    ...model.ledger.map((l) => [
      l.id,
      l.vendor,
      l.item,
      l.amount,
      l.currency,
      l.cycle,
      l.chfMonth,
      l.status,
      l.source,
    ]),
  ];
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/** The plans as CSV. */
export function unitsCsv(model: Model): string {
  const rows: Array<Array<string | number | null>> = [
    [
      "plan",
      "price_30d",
      "fee",
      "ai_at_cap",
      "hosting_share",
      "all_in",
      "all_in_pct",
      "contribution",
      "status",
    ],
    ...model.units.map((u) => [
      u.id,
      u.price30d,
      u.fee,
      u.aiAtCap,
      u.hostingShare,
      u.allIn,
      u.allInPct,
      round(u.contribution),
      u.status,
    ]),
  ];
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}
