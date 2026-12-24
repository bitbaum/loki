/**
 * The one way a pass is given: a settled payment and the operator's own grant
 * both come through here, so neither can forget what the other does.
 *
 * Two steps with different failure modes:
 *  1. The pass itself: ledger row and plan in ONE transaction
 *     (db/queries/billing-grants applyPass). A settlement repeated by the
 *     sender changes nothing; one that failed halfway left nothing behind.
 *  2. The AI time it includes, on a key the vendor caps (lib/plan-engine).
 *     The vendor can be down or the prepaid balance too low, so what is still
 *     owed is on the ledger row, and the daily sweep gives it until it is done.
 *
 * A pass of several months gets its AI time a month at a time: the first at
 * payment, the rest as they fall due. The holder gets everything that was paid
 * for, and Loki never owes a year of it to the vendor on the first day.
 */
import type { Plan } from "@/db/schema/users";
import type { OcBillingGrant } from "@/db/schema/billing-grants";
import type { EngineOutcome } from "@/lib/plan-engine/grant";
import { DAY_MS } from "@/lib/constants/time";

/** One month of a pass, in days: what one allowance of AI time is for. */
export const PASS_PERIOD_DAYS = 30;

/** How many allowances of AI time a pass of this length includes. */
export function passPeriods(periodDays: number): number {
  return Math.max(1, Math.floor(periodDays / PASS_PERIOD_DAYS));
}

/** How many of them are due by now, the first one at once. */
export function periodsDue(
  grant: Pick<OcBillingGrant, "periodDays" | "createdAt">,
  now: Date,
): number {
  const begun = Math.floor(
    (now.getTime() - grant.createdAt.getTime()) / (PASS_PERIOD_DAYS * DAY_MS),
  );
  return Math.min(passPeriods(grant.periodDays), Math.max(0, begun) + 1);
}

/** An operator's own grant; a settled payment carries the payment's id. */
export const MANUAL_GRANT_PREFIX = "manual:";

export type GrantPassInput = {
  userId: string;
  externalId: string;
  plan: Plan;
  periodDays: number;
  amountBtc: string | null;
  /** Give the AI time the plan includes. Always for a paid pass; for a hand
   *  grant only when the operator asks, because it brings no money in. */
  engineWanted: boolean;
};

export type EngineStep = {
  /** Take period `n` of this grant; false when someone else already has. */
  claim: (grantId: string, n: number) => Promise<boolean>;
  release: (grantId: string, n: number) => Promise<void>;
  give: (input: {
    userId: string;
    plan: Plan;
    grantId: string;
    expiresAt: Date;
  }) => Promise<EngineOutcome>;
  /** Tell the operator that somebody's AI time could not be given. */
  tell: () => Promise<void>;
};

async function defaultStep(): Promise<EngineStep> {
  const [queries, engine, alert] = await Promise.all([
    import("@/db/queries/billing-grants"),
    import("@/lib/plan-engine/grant"),
    import("@/lib/alerts/plan-credit-owed"),
  ]);
  return {
    claim: queries.claimEnginePeriod,
    release: queries.releaseEnginePeriod,
    give: engine.grantPlanEngine,
    tell: alert.notePlanCreditOwed,
  };
}

/**
 * Give the next allowance this pass is owed, if one is due. Null when none is.
 * Claimed before the vendor is asked, so two sweeps cannot give it twice, and
 * handed back when it could not be given, so the next sweep tries again.
 */
export async function giveDueEngineTime(
  grant: OcBillingGrant & { userId: string },
  /** When the account's plan ends now: a later renewal moves it. */
  expiresAt: Date,
  now: Date,
  step?: EngineStep,
): Promise<EngineOutcome | null> {
  if (!grant.engineWanted) return null;
  const n = grant.enginePeriodsGiven + 1;
  if (n > periodsDue(grant, now)) return null;
  const { claim, release, give, tell } = step ?? (await defaultStep());
  if (!(await claim(grant.id, n))) return null;
  const made = await give({
    userId: grant.userId,
    plan: grant.plan,
    grantId: n === 1 ? grant.externalId : `${grant.externalId}:${n}`,
    expiresAt,
  }).catch((e: unknown): EngineOutcome => ({
    ok: false,
    reason: "vendor",
    detail: e instanceof Error ? e.message : String(e),
  }));
  // A plan with no AI time in it is owed none: the period stays taken.
  if (!made.ok && made.reason !== "no-allowance") {
    await release(grant.id, n);
    // By hand the form already says so, to the person who pressed the button.
    if (!grant.externalId.startsWith(MANUAL_GRANT_PREFIX)) await tell().catch(() => undefined);
  }
  return made;
}

/** Null: this settlement was already granted. */
export async function grantPass(
  input: GrantPassInput,
  now = new Date(),
): Promise<{ expiresAt: Date; engine: EngineOutcome | null } | null> {
  const { applyPass } = await import("@/db/queries/billing-grants");
  const grant = await applyPass(input, now);
  if (!grant) return null;
  // The pass stands whatever happens here: it is paid and recorded.
  const engine = await giveDueEngineTime(
    { ...grant, userId: input.userId },
    grant.expiresAt,
    now,
  ).catch((e: unknown): EngineOutcome => {
    console.error("[grant-pass] AI time not given:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "vendor", detail: "The AI time could not be given yet." };
  });
  return { expiresAt: grant.expiresAt, engine };
}

/** Daily: every allowance that fell due, or could not be given when it did. */
export async function giveOwedEngineTime(now = new Date()): Promise<number> {
  const { lokiPlanKeys } = await import("@/lib/plan-engine/grant");
  // Without the vendor's management key nothing can be given; it stays owed.
  if (!lokiPlanKeys().managementKey?.trim()) return 0;
  const { listPassesOwedEngine } = await import("@/db/queries/billing-grants");
  let given = 0;
  for (const { grant, userId, planExpiresAt } of await listPassesOwedEngine(now)) {
    const made = await giveDueEngineTime({ ...grant, userId }, planExpiresAt, now).catch(
      () => null,
    );
    if (made?.ok) given++;
  }
  return given;
}
