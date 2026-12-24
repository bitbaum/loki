/**
 * What changing a plan's price or AI time would do, worked out by the same
 * model Business shows (R16.2), and whether it may be saved. Pure.
 */
import { breakEven, type Check, type Model } from "@/lib/business/model";
import type { LoadedBusinessModel, PlanTrial } from "@/lib/admin/business-model";

export type PlanPreview = {
  /** Null when the model's inputs are not on this server. */
  figures: {
    /** What serving one sale costs at most, in francs. */
    cost: number;
    /** What is left of the price after that. */
    left: number;
    /** Sales of this plan alone that cover the known monthly costs. */
    breakEven: number | null;
  } | null;
  /** Checks of this plan that fail with the change, in plain words. */
  failing: string[];
  /** True when a sale would cost more than it brings in, or nobody can say. */
  needsLossYes: boolean;
  /** True when OrangeCat already takes money for this plan, at its own price. */
  needsOrangeCatYes: boolean;
};

const PLAIN: [RegExp, string][] = [
  [/no sale loses money/, "A sale would cost more than it brings in."],
  [/AI at most/, "AI would take more than its share of the price."],
  [/serving a sale costs at most/, "Serving a sale would take too much of the price."],
];

function failingFor(plan: string, checks: readonly Check[]): string[] {
  return checks
    .filter((c) => !c.ok && c.message.startsWith(`${plan}:`))
    .map((c) => PLAIN.find(([re]) => re.test(c.message))?.[1] ?? "A check of the model fails.");
}

function unitOf(model: Model, plan: string) {
  return model.units.find((u) => u.id === plan) ?? null;
}

export function previewPlanChange(input: {
  trial: PlanTrial;
  priceNow: number;
  /** The model, loaded with the trial in it. */
  finance: LoadedBusinessModel;
  /** The plan can be paid for on OrangeCat now. */
  onSale: boolean;
}): PlanPreview {
  const { trial, finance } = input;
  const needsOrangeCatYes = input.onSale && trial.priceMonthly !== input.priceNow;
  const unit = finance.state === "ready" ? unitOf(finance.model, trial.plan) : null;
  if (finance.state !== "ready" || !unit)
    return { figures: null, failing: [], needsLossYes: true, needsOrangeCatYes };
  return {
    figures: {
      cost: unit.allIn,
      left: Math.round((unit.price30d - unit.allIn) * 100) / 100,
      breakEven: breakEven(unit, finance.model.toolsBurn),
    },
    failing: failingFor(trial.plan, finance.checks),
    needsLossYes: unit.allIn >= unit.price30d,
    needsOrangeCatYes,
  };
}

/** Why a change may not be saved yet, or null when it may. */
export function refusal(
  preview: PlanPreview,
  yes: { loss?: boolean; orangeCat?: boolean },
): string | null {
  if (preview.needsLossYes && !yes.loss)
    return preview.figures
      ? "A sale would lose money. Confirm that you want this."
      : "What a sale costs cannot be worked out on this server. Confirm that you checked it.";
  if (preview.needsOrangeCatYes && !yes.orangeCat)
    return "OrangeCat takes the payment at its own price. Change the pass there first, then confirm.";
  return null;
}
