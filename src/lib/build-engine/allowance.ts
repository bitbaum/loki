import type { Plan, PlanStatus } from "@/db/schema/users";
import { PLAN_LIMITS } from "@/lib/plan";
import { WELCOME_BUILDS, WELCOME_BUILDS_RULE } from "@/config/welcome-changes";
import type { FreeBuildEngine } from "./free-engine";

/** Which engine paid for a run — recorded on the run (payload.engine). */
export const RUN_ENGINE = {
  /** The person's own sign-in or key. Never counted, never capped. */
  OWN: "own",
  /** One of the account's welcome builds: free models, a key that cannot spend. */
  FREE_WELCOME: "free-welcome",
  /** A welcome build from before 23 Dec 2026, on Loki's paid key. Never given
   *  out now; kept so those runs still count, in money and in number. */
  LOKI_WELCOME: "loki-welcome",
  /** One of the plan's builds this month, on the person's capped plan key. */
  LOKI_PLAN: "loki-plan",
  /** Loki's key, the operator's own run (no count; the global cap only). */
  LOKI_OPERATOR: "loki-operator",
} as const;
export type RunEngine = (typeof RUN_ENGINE)[keyof typeof RUN_ENGINE];

/** Every engine that spends Loki's money (LOKI_WELCOME: runs already made): all of them count against ONE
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
  "Loki's AI is used up for everyone this month. Build on your own sign-in or key, or try again next month.";

export type BuildAllowanceInput = {
  account: { plan: Plan; planStatus: PlanStatus | null; planExpiresAt: Date | null };
  /** Welcome builds this account has run, ever. */
  welcomeUsed: number;
  /** Somebody answers for this account: a confirmed address, or an OrangeCat
   *  sign-in. Without it, welcome builds would be there for any made-up one. */
  confirmed: boolean;
  /** Is a free model, on a key that cannot spend, there to run them on? */
  free: FreeBuildEngine["state"];
  /** The account holds its plan's own key, capped at what the pass includes. */
  planKey: boolean;
  /** Plan builds this account has run this calendar month. */
  planUsedThisMonth: number;
  /** The month's global cap on Loki's key is reached (db/queries/loki-key-spend.ts). */
  capReached: boolean;
  now: Date;
};

export type BuildAllowance = {
  /** The engine the next build would run on, or null: none left. */
  engine: typeof RUN_ENGINE.FREE_WELCOME | typeof RUN_ENGINE.LOKI_PLAN | null;
  welcomeLeft: number;
  planLeft: number;
  /** Why there is none, in the person's words. */
  reason: string | null;
};

const OWN_WAY = "Build on your own sign-in or key";

/**
 * What an account may still build without its own AI tool. Pure.
 *
 * Paid AI is for a subscriber only: a live plan, builds left on it this
 * month, the plan's own capped key, and room under the month's ONE cap. An
 * account without all four can still have welcome builds, on free models and
 * nothing else: there is no path from a welcome build to a key that pays.
 */
export function buildAllowance(input: BuildAllowanceInput): BuildAllowance {
  const { account, capReached } = input;
  const included = PLAN_LIMITS.buildsMonthly[account.plan];
  const welcomeLeft = Math.max(0, WELCOME_BUILDS - input.welcomeUsed);
  const subscriber =
    included > 0 &&
    account.planStatus === "active" &&
    !(account.planExpiresAt && account.planExpiresAt.getTime() <= input.now.getTime());
  const planLeft =
    subscriber && input.planKey ? Math.max(0, included - input.planUsedThisMonth) : 0;

  if (planLeft > 0 && !capReached)
    return { engine: RUN_ENGINE.LOKI_PLAN, welcomeLeft, planLeft, reason: null };
  if (welcomeLeft > 0 && input.confirmed && input.free === "ready")
    return { engine: RUN_ENGINE.FREE_WELCOME, welcomeLeft, planLeft, reason: null };

  const reason = (): string => {
    if (planLeft > 0) return LOKI_KEY_CAP_REACHED_MESSAGE;
    if (subscriber && !input.planKey)
      return `Your plan has no AI time for builds on it. ${OWN_WAY}.`;
    if (welcomeLeft > 0 && !input.confirmed)
      return `Confirm your email address first: the link is in the mail Loki sent you. Then your welcome builds can start. ${OWN_WAY} to start now.`;
    if (welcomeLeft > 0 && input.free === "unknown")
      return `The free models could not be checked just now, so nothing was started. Try again in a minute. ${OWN_WAY} to start now.`;
    if (welcomeLeft > 0)
      return `${WELCOME_BUILDS_RULE} No free model can take a build right now. ${OWN_WAY}.`;
    if (subscriber)
      return `Your plan's ${included} builds on Loki's AI are used up this month. ${OWN_WAY} until it resets.`;
    return `Your welcome builds are used up. ${OWN_WAY}, or choose a plan with builds on Loki's AI.`;
  };
  return { engine: null, welcomeLeft, planLeft, reason: reason() };
}
