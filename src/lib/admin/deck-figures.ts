/**
 * The figures Loki's presentations show (redesign PRD 9.2 point 5): each
 * from the place that already holds it, with that place named. Prices and
 * included AI from the files Pricing reads; accounts and revenue from the
 * same export the owner's admin reads; costs and break-even from the
 * financial model when its inputs are on the server. A figure with no
 * reading has a null value and says why; nothing is typed here.
 *
 * Pure: it is given what was loaded.
 */
import { PRICING_CURRENCY, PRICING_PLANS } from "@/config/plans";
import { planEngineUsd } from "@/lib/plan";
import type { AdminMetricsExport } from "@/lib/admin-metrics/export";
import { businessFigures } from "@/lib/admin/overview";
import type { LoadedBusinessModel } from "@/lib/admin/business-model";
import { breakEven } from "@/lib/business/model";
import type { DeckFigure } from "@/lib/business/deck";

export function deckFigures(input: {
  metrics: AdminMetricsExport | null;
  finance: LoadedBusinessModel;
}): Record<string, DeckFigure> {
  const out: Record<string, DeckFigure> = {};

  for (const plan of PRICING_PLANS) {
    if (!plan.priceMonthly) continue;
    out[`price.${plan.key}`] = {
      label: plan.name,
      value: `${PRICING_CURRENCY} ${plan.priceMonthly} a month`,
      source: "The Pricing page",
      href: "/pricing",
    };
    const usd = planEngineUsd(plan.key);
    out[`ai.${plan.key}`] = {
      label: `AI included in ${plan.name}`,
      value: usd > 0 ? `USD ${usd} at the model makers' list prices` : null,
      source: "The Pricing page",
      href: "/pricing",
    };
  }

  // The same four figures Business › Overview shows, with their own sources.
  const keys = ["accounts.active", "accounts.signups", "accounts.paying", "revenue.monthly"];
  if (input.metrics) {
    businessFigures(input.metrics).forEach((f, i) => {
      out[keys[i]!] = { label: f.label, value: f.known ? f.value : null, source: f.source };
    });
  } else {
    for (const key of keys)
      out[key] = { label: key, value: null, source: "The metrics could not be read just now." };
  }

  const finance = input.finance;
  const none = (label: string): DeckFigure => ({
    label,
    value: null,
    source:
      finance.state === "not-set"
        ? "The financial model's inputs are not on this server."
        : "The financial model's inputs could not be used.",
  });
  if (finance.state === "ready") {
    const { model } = finance;
    const left =
      model.unknownCosts.length > 0
        ? ` Left out, not known: ${model.unknownCosts.join(", ")}.`
        : "";
    out["costs.monthly"] = {
      label: "Known costs a month",
      value: `CHF ${model.toolsBurn.toFixed(2)}`,
      source: `Finance's cost ledger, as of ${model.asOf}.${left}`,
    };
    const most = Math.max(...model.units.map((u) => u.allInPct));
    out["sale.costs.most"] = {
      label: "Serving a sale costs at most",
      value: `${most}% of its price`,
      source:
        "The financial model: the payment fee, included AI fully used, a share of the server.",
    };
    for (const unit of model.units) {
      const n = breakEven(unit, model.toolsBurn);
      out[`breakeven.${unit.id}`] = {
        label: `${unit.name} sales that cover the costs`,
        value: n === null ? null : String(n),
        source: "The financial model: known monthly costs over what one sale leaves.",
      };
    }
  } else {
    out["costs.monthly"] = none("Known costs a month");
    out["sale.costs.most"] = none("Serving a sale costs at most");
    for (const plan of PRICING_PLANS)
      if (plan.priceMonthly)
        out[`breakeven.${plan.key}`] = none(`${plan.name} sales that cover the costs`);
  }
  return out;
}
