/**
 * Finance's inputs file as the model reads it (lib/business/model). Finance
 * keeps one file for every product (`inputs.yaml`: `fx`, `rules`,
 * `payment_fees`, `costs`, `plans`, each number with its source and status).
 * This takes that file's content, as parsed JSON, and returns the model's
 * inputs for ONE product, or says what is wrong with the file.
 *
 * Reusable: the product names itself (`app`) and its hosting line; nothing
 * here is a product's. Pure, and strict: a number that is missing is an
 * error or a null, never a default.
 */
import type { CostLine, Currency, ModelInputs, PlanInput, Status } from "./model";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const STATUSES: readonly Status[] = ["fact", "assumption", "unknown"];
const status = (v: unknown): Status | null =>
  STATUSES.includes(v as Status) ? (v as Status) : null;
const CURRENCIES: readonly Currency[] = ["CHF", "USD", "EUR"];

export function fromFinanceInputs(
  raw: unknown,
  product: {
    /** Only this product's plans; null for every plan in the file. */
    app: string | null;
    /** The cost line that is the hosting bill. */
    hostingCostId: string | null;
    /**
     * The product's own plans, made from the file's exchange rates. When
     * given, the file's plans are not read: the prices a product sells at
     * come from the product, so its pricing page and this model cannot
     * disagree (PRD 9.4 point 2, "one connected source").
     */
    plans?: (fx: ModelInputs["fx"]) => PlanInput[];
  },
): { inputs: ModelInputs } | { error: string } {
  if (!isObj(raw)) return { error: "The file is not an object." };
  const fx = raw.fx;
  if (!isObj(fx) || num(fx.usd_chf) === null || num(fx.eur_chf) === null)
    return { error: "fx.usd_chf and fx.eur_chf are missing." };
  const rules = raw.rules;
  if (
    !isObj(rules) ||
    num(rules.ai_cap_pct) === null ||
    num(rules.sale_cost_ceiling_pct) === null ||
    num(rules.hosting_share_users) === null ||
    (rules.hosting_share_users as number) <= 0
  )
    return {
      error:
        "rules.ai_cap_pct, rules.sale_cost_ceiling_pct or rules.hosting_share_users is missing.",
    };
  const fees = raw.payment_fees;
  const chosen = isObj(fees) ? fees[str(fees.default)] : null;
  if (!isObj(chosen) || num(chosen.pct) === null || num(chosen.fixed) === null)
    return { error: "payment_fees has no default fee with pct and fixed." };
  if (!Array.isArray(raw.costs) || !Array.isArray(raw.plans))
    return { error: "costs or plans is not a list." };

  const costs: CostLine[] = [];
  for (const [i, c] of raw.costs.entries()) {
    if (!isObj(c)) return { error: `costs[${i}] is not an object.` };
    const s = status(c.status);
    const currency = CURRENCIES.find((k) => k === c.currency);
    const cycle = c.cycle === "monthly" || c.cycle === "yearly" ? c.cycle : null;
    if (!str(c.id) || !s || !currency || !cycle)
      return {
        error: `costs[${i}] (${str(c.id) || "no id"}) lacks an id, a status, a currency or a cycle.`,
      };
    if (c.amount !== null && num(c.amount) === null)
      return { error: `costs[${i}] (${str(c.id)}): the amount is neither a number nor null.` };
    costs.push({
      id: str(c.id),
      vendor: str(c.vendor),
      item: str(c.item) || str(c.id),
      amount: num(c.amount),
      currency,
      cycle,
      status: s,
      source: str(c.source),
      ...(c.note ? { note: str(c.note) } : {}),
    });
  }
  if (product.hostingCostId && !costs.some((c) => c.id === product.hostingCostId))
    return { error: `The hosting line "${product.hostingCostId}" is not among the costs.` };

  const rates = { usdChf: fx.usd_chf as number, eurChf: fx.eur_chf as number };
  const plans: PlanInput[] = product.plans ? product.plans(rates) : [];
  for (const [i, p] of (product.plans ? [] : raw.plans).entries()) {
    if (!isObj(p)) return { error: `plans[${i}] is not an object.` };
    if (product.app !== null && p.app !== product.app) continue;
    const s = status(p.status);
    if (
      !str(p.id) ||
      num(p.price) === null ||
      num(p.period_days) === null ||
      !s ||
      typeof p.ai !== "boolean"
    )
      return {
        error: `plans[${i}] (${str(p.id) || "no id"}) lacks an id, a price, period_days, ai or a status.`,
      };
    plans.push({
      id: str(p.id),
      name: str(p.name) || str(p.id),
      price: p.price as number,
      periodDays: p.period_days as number,
      ai: p.ai,
      aiCapChf: num(p.ai_cap_chf),
      status: s,
    });
  }
  if (plans.length === 0)
    return {
      error: product.app ? `The file has no plan for "${product.app}".` : "The file has no plan.",
    };

  return {
    inputs: {
      asOf: str(raw.as_of),
      fx: rates,
      rules: {
        aiCapPct: rules.ai_cap_pct as number,
        saleCostCeilingPct: rules.sale_cost_ceiling_pct as number,
        hostingShareUsers: rules.hosting_share_users as number,
      },
      fee: {
        pct: chosen.pct as number,
        fixed: chosen.fixed as number,
        source: str(chosen.source),
        status: status(chosen.status) ?? "assumption",
      },
      hostingCostId: product.hostingCostId,
      costs,
      plans,
    },
  };
}
