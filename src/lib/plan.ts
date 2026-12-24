import type { Plan } from "@/db/schema/users";
import { engineUsdInForce } from "@/lib/owner-settings/live";

export const PLAN_LIMITS = {
  projects: {
    free: 3,
    personal: 5,
    pro: Infinity,
    team: Infinity,
  },
  /**
   * Loki answers a month past the free pool's daily share (lib/ai-budget/gate.ts).
   *
   * Free has none: it lives on the shared daily pool and the person's own key.
   * The paid figures are sized so the AI under them costs a fraction of the
   * price: an answer is ~8,000 tokens, which on a paid open model (gpt-oss-120b
   * at Groq's list price, Oct 2026: $0.15 in / $0.60 out per million) is about
   * $0.002 — so Personal's 1,000 is ~$2 against CHF 15, Team's 8,000 ~$16
   * against CHF 90. A Team's allowance is the account's, shared by its seats.
   */
  aiAnswersMonthly: {
    free: 0,
    personal: 1_000,
    pro: 3_000,
    team: 8_000,
  },
  /**
   * Builds a month on LOKI'S engine (docs/master-plan-2026-10.md decision 6):
   * a bounded number, never an open-ended model bill. Past it, and on Free
   * past the welcome builds (config/welcome-changes.ts), the person builds on
   * their own sign-in or key, which no plan limits. First figures; re-read
   * against the real cost per build on System → Capacity.
   */
  buildsMonthly: {
    free: 0,
    personal: 10,
    pro: 40,
    team: 100,
  },
  /**
   * Engine time a paid pass includes, in USD at the vendor's list price
   * (lib/plan-engine): frontier models for chat AND builds, on a key OpenRouter
   * caps at exactly this. Profitable by construction (George, 2026-12-07:
   * "no money to operate at a loss"): even fully spent, with 1 USD = 1 CHF and
   * OpenRouter's 5.5% on credits, it costs under half the price —
   * Personal CHF 5.28 of 15, Pro 15.83 of 40, Team 42.20 of 90. A Team's is
   * the account's, shared by its seats. Proposed figures; one edit here.
   */
  engineUsdPerPass: {
    free: 0,
    personal: 5,
    pro: 15,
    team: 40,
  },
} satisfies Record<string, Record<Plan, number>>;

/**
 * Engine time one paid pass of this plan includes, in USD. 0 = none. The
 * owner's change in Business wins over the figure above; a pass already paid
 * keeps the time it was granted, on its own key.
 */
export function planEngineUsd(plan: Plan): number {
  return engineUsdInForce(plan, PLAN_LIMITS.engineUsdPerPass[plan]);
}

/**
 * Roughly how many everyday frontier answers that buys, for the page: an
 * answer of ~2,000 tokens in and 700 out on Sonnet-class pricing ($2 / $10
 * per million, OpenRouter's catalogue 2026-12-07) is about $0.011.
 */
export const SONNET_CLASS_USD_PER_ANSWER = 0.011;
export function approxFrontierAnswers(usd: number): number {
  return Math.floor(usd / SONNET_CLASS_USD_PER_ANSWER / 100) * 100;
}

/** What one plan answer is counted as, against the monthly allowance. */
export const PLAN_TOKENS_PER_ANSWER = 8_000;

export function getProjectLimit(plan: Plan): number {
  return PLAN_LIMITS.projects[plan];
}

/** True when limit should be shown as "Unlimited" rather than a number. */
export function isUnlimitedProjects(plan: Plan): boolean {
  return !Number.isFinite(PLAN_LIMITS.projects[plan]);
}

/** The plan's monthly AI allowance in tokens, as the gate counts it. */
export function planAiTokensMonthly(plan: Plan): number {
  return PLAN_LIMITS.aiAnswersMonthly[plan] * PLAN_TOKENS_PER_ANSWER;
}
