/**
 * Loki's money model, loaded for Business (redesign PRD 9.2 point 4). Reads
 * Finance's inputs from the file the operator named (config/business/model)
 * and builds the model and its checks (lib/business). Server only: it reads
 * a file. It never throws: no file, an unreadable one and a wrong one are
 * each said in words, and no figure is shown for them.
 */
import fs from "node:fs";
import { BUSINESS_MODEL } from "@/config/business/model";
import { fromFinanceInputs } from "@/lib/business/finance-inputs";
import {
  buildModel,
  checkModel,
  type Check,
  type Model,
  type ModelInputs,
  type PlanInput,
} from "@/lib/business/model";
import { PRICING_PLANS } from "@/config/plans";
import type { Plan } from "@/db/schema/users";
import { planEngineUsd } from "@/lib/plan";

/** A price and AI time to try in the model, before anything is saved (R16.2). */
export type PlanTrial = { plan: Plan; priceMonthly: number; engineUsd: number };

/**
 * Loki's plans as the model reads them, from the SAME source the Pricing
 * page reads (config/plans, lib/plan): the price, and the AI a pass includes
 * at what it costs (its USD at list price, the credit fee on top, in CHF at
 * Finance's rate). So a price or an allowance changed there changes here,
 * and the checks run on what is really sold, not on a second list
 * (redesign PRD 9.4 point 2). Free is not a sale and is not in the model.
 */
export function lokiPlans(fx: ModelInputs["fx"], trying?: PlanTrial): PlanInput[] {
  return PRICING_PLANS.filter((p) => (p.priceMonthly ?? 0) > 0).map((p) => {
    const tried = trying?.plan === p.key ? trying : null;
    const usd = tried?.engineUsd ?? planEngineUsd(p.key);
    return {
      id: p.key,
      name: p.name,
      price: tried?.priceMonthly ?? p.priceMonthly!,
      periodDays: 30,
      ai: usd > 0,
      aiCapChf: usd > 0 ? usd * (1 + BUSINESS_MODEL.aiCreditFeePct) * fx.usdChf : null,
      status: "fact",
      source: "src/config/plans.ts and src/lib/plan.ts, as Pricing shows them",
    };
  });
}

export type LoadedBusinessModel =
  | { state: "ready"; inputs: ModelInputs; model: Model; checks: Check[] }
  /** No file is named on this server. */
  | { state: "not-set" }
  /** A file is named and could not be used. */
  | { state: "unusable"; why: string };

/** Never larger than this: the inputs are a page of numbers. */
const MAX_BYTES = 512 * 1024;

export function loadBusinessModel(
  env: Record<string, string | undefined> = process.env,
  read: (file: string) => string = (file) => {
    if (fs.statSync(file).size > MAX_BYTES) throw new Error("too large");
    return fs.readFileSync(file, "utf8");
  },
  trying?: PlanTrial,
): LoadedBusinessModel {
  const file = env.LOKI_BUSINESS_INPUTS_FILE?.trim();
  if (!file) return { state: "not-set" };
  let raw: unknown;
  try {
    raw = JSON.parse(read(file));
  } catch {
    // The path is the operator's; it is not shown on a page.
    return { state: "unusable", why: "The inputs file could not be read as JSON." };
  }
  const parsed = fromFinanceInputs(raw, {
    app: null,
    hostingCostId: BUSINESS_MODEL.hostingCostId,
    plans: (fx) => lokiPlans(fx, trying),
  });
  if ("error" in parsed) return { state: "unusable", why: parsed.error };
  const model = buildModel(parsed.inputs);
  return { state: "ready", inputs: parsed.inputs, model, checks: checkModel(parsed.inputs, model) };
}
