import type { Plan, PlanStatus } from "@/db/schema/users";
import { PLAN_LIMITS } from "@/lib/plan";
import { WELCOME_BUILDS } from "@/config/welcome-changes";

/** Which engine paid for a run — recorded on the run (payload.engine). */
export const RUN_ENGINE = {
  /** The person's own sign-in or key. Never counted, never capped. */
  OWN: "own",
  /** Loki's key, one of the account's welcome builds. */
  LOKI_WELCOME: "loki-welcome",
  /** Loki's key, one of the plan's builds this month. */
  LOKI_PLAN: "loki-plan",
  /** Loki's key, the operator's own run (no count; the global cap only). */
  LOKI_OPERATOR: "loki-operator",
} as const;
export type RunEngine = (typeof RUN_ENGINE)[keyof typeof RUN_ENGINE];

/** Every engine that spends Loki's own key: all of them count against ONE
 *  monthly cap (config/welcome-changes.ts LOKI_KEY_MONTHLY_CAP_CHF). */
export const LOKI_KEY_ENGINES = [
  RUN_ENGINE.LOKI_WELCOME,
  RUN_ENGINE.LOKI_PLAN,
  RUN_ENGINE.LOKI_OPERATOR,
] as const;
export const isLokiKeyEngine = (engine: string | null | undefined): boolean =>
  (LOKI_KEY_ENGINES as readonly string[]).includes(engine ?? "");

/** Said when the month's cap on Loki's key is reached, to anyone but the operator. */
export const LOKI_KEY_CAP_REACHED_MESSAGE =
  "Loki's engine is used up for everyone this month. Build on your own sign-in or key, or try again next month.";

export type BuildAllowanceInput = {
  account: { plan: Plan; planStatus: PlanStatus | null; planExpiresAt: Date | null };
  /** Welcome builds this account has run, ever. */
  welcomeUsed: number;
  /** Plan builds this account has run this calendar month. */
  planUsedThisMonth: number;
  /** The month's global cap on Loki's key is reached (db/queries/loki-key-spend.ts). */
  capReached: boolean;
  now: Date;
};

export type BuildAllowance = {
  /** The engine the next build on Loki's key would run on, or null: none left. */
  engine: typeof RUN_ENGINE.LOKI_WELCOME | typeof RUN_ENGINE.LOKI_PLAN | null;
  welcomeLeft: number;
  planLeft: number;
  /** Why there is none, in the person's words. */
  reason: string | null;
};

/**
 * What an account may still build on Loki's engine. Pure. Welcome builds
 * first, then the plan's monthly builds while the plan is live — and neither
 * once the month's ONE cap on Loki's key is reached, whatever is left.
 */
export function buildAllowance(input: BuildAllowanceInput): BuildAllowance {
  const welcomeLeft = Math.max(0, WELCOME_BUILDS - input.welcomeUsed);
  const capReached = input.capReached;
  const planLive =
    input.account.planStatus !== "past_due" &&
    !(input.account.planExpiresAt && input.account.planExpiresAt.getTime() <= input.now.getTime());
  const planLeft = planLive
    ? Math.max(0, PLAN_LIMITS.buildsMonthly[input.account.plan] - input.planUsedThisMonth)
    : 0;

  if (welcomeLeft > 0 && !capReached)
    return { engine: RUN_ENGINE.LOKI_WELCOME, welcomeLeft, planLeft, reason: null };
  if (planLeft > 0 && !capReached)
    return { engine: RUN_ENGINE.LOKI_PLAN, welcomeLeft, planLeft, reason: null };
  const reason =
    capReached && (welcomeLeft > 0 || planLeft > 0)
      ? LOKI_KEY_CAP_REACHED_MESSAGE
      : PLAN_LIMITS.buildsMonthly[input.account.plan] > 0 && planLive
        ? `Your plan's ${PLAN_LIMITS.buildsMonthly[input.account.plan]} builds on Loki's engine are used up this month. Build on your own sign-in or key until it resets.`
        : "Your welcome builds are used up. Build on your own sign-in or key, or choose a plan with builds on Loki's engine.";
  return { engine: null, welcomeLeft, planLeft, reason };
}
