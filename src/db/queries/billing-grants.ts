import { db } from "@/db";
import { ocBillingGrants, type OcBillingGrant } from "@/db/schema/billing-grants";
import { and, eq, gte, lt, ne } from "drizzle-orm";
import { users } from "@/db/schema";
import { renewedPassExpiry } from "@/lib/billing/pass-renewal";

/**
 * Give a pass: the ledger row and the account's plan, together or not at all.
 *
 * `externalId` is unique, so a settlement sent twice inserts nothing and
 * returns null. The account's row is locked first: two payments settling at
 * the same moment each add their days instead of both starting from one end.
 */
export async function applyPass(
  input: Pick<
    OcBillingGrant,
    "externalId" | "plan" | "periodDays" | "amountBtc" | "engineWanted"
  > & { userId: string },
  now: Date,
): Promise<OcBillingGrant | null> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ plan: users.plan, planExpiresAt: users.planExpiresAt })
      .from(users)
      .where(eq(users.id, input.userId))
      .for("update");
    if (!current) throw new Error("no such account");
    // Renewing early adds the days to the end instead of discarding them.
    const expiresAt = renewedPassExpiry({
      current,
      plan: input.plan,
      periodDays: input.periodDays,
      paidAt: now,
    });
    const [grant] = await tx
      .insert(ocBillingGrants)
      .values({ ...input, expiresAt, createdAt: now })
      .onConflictDoNothing({ target: ocBillingGrants.externalId })
      .returning();
    if (!grant) return null;
    await tx
      .update(users)
      .set({
        plan: input.plan,
        planStatus: "active",
        planExpiresAt: expiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, input.userId));
    return grant;
  });
}

/** Take allowance `n` of a pass. False when it was already taken. */
export async function claimEnginePeriod(grantId: string, n: number): Promise<boolean> {
  const taken = await db
    .update(ocBillingGrants)
    .set({ enginePeriodsGiven: n })
    .where(and(eq(ocBillingGrants.id, grantId), eq(ocBillingGrants.enginePeriodsGiven, n - 1)))
    .returning({ id: ocBillingGrants.id });
  return taken.length > 0;
}

/** Hand it back: it could not be given, and is still owed. */
export async function releaseEnginePeriod(grantId: string, n: number): Promise<void> {
  await db
    .update(ocBillingGrants)
    .set({ enginePeriodsGiven: n - 1 })
    .where(and(eq(ocBillingGrants.id, grantId), eq(ocBillingGrants.enginePeriodsGiven, n)));
}

/** Passes that come with AI time, on accounts whose plan they still are. */
export async function listPassesOwedEngine(now: Date) {
  const rows = await db
    .select({ grant: ocBillingGrants, userId: users.id, planExpiresAt: users.planExpiresAt })
    .from(ocBillingGrants)
    .innerJoin(users, eq(users.id, ocBillingGrants.userId))
    .where(
      and(
        eq(ocBillingGrants.engineWanted, true),
        eq(users.plan, ocBillingGrants.plan),
        gte(ocBillingGrants.expiresAt, now),
        gte(users.planExpiresAt, now),
      ),
    )
    .orderBy(ocBillingGrants.createdAt);
  return rows.flatMap((r) => (r.planExpiresAt ? [{ ...r, planExpiresAt: r.planExpiresAt }] : []));
}

/**
 * Downgrade every user whose pass has lapsed → free. Returns the count. Only
 * touches non-free users with an expiry in the past; a plan without an end
 * (planExpiresAt null) is left alone. Idempotent — a second run finds none.
 */
export async function downgradeExpiredPlans(now = new Date()): Promise<number> {
  return (await downgradeExpiredPlanUsers(now)).length;
}

/** The same sweep, naming who was downgraded — so their plan engine keys can be ended. */
export async function downgradeExpiredPlanUsers(now = new Date()): Promise<string[]> {
  const rows = await db
    .update(users)
    .set({ plan: "free", planStatus: "canceled", planExpiresAt: null, updatedAt: new Date() })
    .where(and(ne(users.plan, "free"), lt(users.planExpiresAt, now)))
    .returning({ id: users.id });
  return rows.map((r) => r.id);
}

/** Grants for a user, oldest first — audit/history surface. */
export async function listOcBillingGrants(userId: string) {
  return db
    .select()
    .from(ocBillingGrants)
    .where(eq(ocBillingGrants.userId, userId))
    .orderBy(ocBillingGrants.createdAt);
}

/** Passes in force whose end lies in [from, to), with who holds them. */
export async function listPassesEndingBefore(from: Date, to: Date) {
  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      plan: users.plan,
      expiresAt: users.planExpiresAt,
    })
    .from(users)
    .where(
      and(ne(users.plan, "free"), gte(users.planExpiresAt, from), lt(users.planExpiresAt, to)),
    );
  return rows.flatMap((r) => (r.expiresAt ? [{ ...r, expiresAt: r.expiresAt }] : []));
}
