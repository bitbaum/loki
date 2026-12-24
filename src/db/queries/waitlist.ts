/**
 * The waitlist's only reads and writes (rules in lib/waitlist.ts). Nothing
 * here touches `users` except to ask, in the purge, whether an address has
 * signed up since.
 */
import { emailColumnsMatchSql } from "@/lib/email-normalize";
import { and, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { users, waitlistEntries, waitlistRateLimits } from "@/db/schema";
import {
  hashWaitlistToken,
  mayResend,
  newWaitlistToken,
  purgeCutoffs,
  type WaitlistJoin,
} from "@/lib/waitlist";

/**
 * Put an address on the list, or refresh an unconfirmed one. Returns the link
 * secret when a confirmation mail should go out, null when none should (the
 * address is already confirmed, or was mailed moments ago). The caller answers
 * the same either way.
 */
export async function joinWaitlist(
  input: Pick<WaitlistJoin, "email" | "name" | "useCase">,
  now: Date = new Date(),
): Promise<{ token: string | null }> {
  const [existing] = await db
    .select({
      id: waitlistEntries.id,
      requestedAt: waitlistEntries.requestedAt,
      confirmedAt: waitlistEntries.confirmedAt,
    })
    .from(waitlistEntries)
    .where(eq(waitlistEntries.email, input.email))
    .limit(1);

  const token = newWaitlistToken();
  const tokenHash = hashWaitlistToken(token);

  if (!existing) {
    const inserted = await db
      .insert(waitlistEntries)
      .values({
        email: input.email,
        name: input.name,
        useCase: input.useCase,
        tokenHash,
        requestedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: waitlistEntries.id });
    return { token: inserted.length > 0 ? token : null };
  }

  if (existing.confirmedAt || !mayResend(existing.requestedAt, now)) return { token: null };

  // A new link replaces the old one; what they typed this time wins.
  await db
    .update(waitlistEntries)
    .set({
      tokenHash,
      requestedAt: now,
      ...(input.name ? { name: input.name } : {}),
      ...(input.useCase ? { useCase: input.useCase } : {}),
    })
    .where(and(eq(waitlistEntries.id, existing.id), isNull(waitlistEntries.confirmedAt)));
  return { token };
}

/** The double opt-in: records the time once. False for an unknown or deleted link. */
export async function confirmWaitlist(token: string, now: Date = new Date()): Promise<boolean> {
  const rows = await db
    .update(waitlistEntries)
    // The time as text with its type: postgres-js cannot serialise a Date
    // handed raw to a `sql` template, and this threw on every confirmation
    // (found 11 Dec 2026; scripts/test/no-raw-date-in-sql.ts ends the class).
    .set({
      confirmedAt: sql`coalesce(${waitlistEntries.confirmedAt}, ${now.toISOString()}::timestamptz)`,
    })
    .where(eq(waitlistEntries.tokenHash, hashWaitlistToken(token)))
    .returning({ id: waitlistEntries.id });
  return rows.length > 0;
}

/** The delete link: removes the entry entirely. False when there was none. */
export async function leaveWaitlist(token: string): Promise<boolean> {
  const rows = await db
    .delete(waitlistEntries)
    .where(eq(waitlistEntries.tokenHash, hashWaitlistToken(token)))
    .returning({ id: waitlistEntries.id });
  return rows.length > 0;
}

/**
 * Count one submit against a hashed key in a fixed window, across every app
 * process. True while within the limit.
 */
export async function hitWaitlistRateLimit(
  keyHash: string,
  windowStart: Date,
  limit: number,
): Promise<boolean> {
  const [row] = await db
    .insert(waitlistRateLimits)
    .values({ keyHash, windowStart, hits: 1 })
    .onConflictDoUpdate({
      target: [waitlistRateLimits.keyHash, waitlistRateLimits.windowStart],
      set: { hits: sql`${waitlistRateLimits.hits} + 1` },
    })
    .returning({ hits: waitlistRateLimits.hits });
  return (row?.hits ?? 1) <= limit;
}

export interface WaitlistPurgeResult {
  unconfirmed: number;
  retention: number;
  signedUp: number;
  rateRows: number;
}

/**
 * The purge's four deletes, built but not run (drizzle builders run when
 * awaited), so a test can read their SQL. Mirrors purgeReason in lib/waitlist.ts.
 */
export function purgeQueries(now: Date = new Date()) {
  const cut = purgeCutoffs(now);
  return {
    signedUp: db
      .delete(waitlistEntries)
      .where(
        sql`exists (select 1 from ${users} where ${emailColumnsMatchSql(users.email, waitlistEntries.email)})`,
      )
      .returning({ id: waitlistEntries.id }),
    unconfirmed: db
      .delete(waitlistEntries)
      .where(
        and(
          isNull(waitlistEntries.confirmedAt),
          lt(waitlistEntries.requestedAt, cut.unconfirmedBefore),
        ),
      )
      .returning({ id: waitlistEntries.id }),
    retention: db
      .delete(waitlistEntries)
      .where(
        or(
          lt(waitlistEntries.confirmedAt, cut.retainedBefore),
          and(
            isNull(waitlistEntries.confirmedAt),
            lt(waitlistEntries.requestedAt, cut.retainedBefore),
          ),
        ),
      )
      .returning({ id: waitlistEntries.id }),
    rateRows: db
      .delete(waitlistRateLimits)
      .where(lt(waitlistRateLimits.windowStart, cut.rateRowsBefore))
      .returning({ keyHash: waitlistRateLimits.keyHash }),
  };
}

/** The daily purge (crons/purge-waitlist). */
export async function purgeWaitlist(now: Date = new Date()): Promise<WaitlistPurgeResult> {
  const q = purgeQueries(now);
  const signedUp = await q.signedUp;
  const unconfirmed = await q.unconfirmed;
  const retention = await q.retention;
  const rateRows = await q.rateRows;
  return {
    unconfirmed: unconfirmed.length,
    retention: retention.length,
    signedUp: signedUp.length,
    rateRows: rateRows.length,
  };
}

/**
 * How many people are on the waitlist, for the owner's Business page: all of
 * them, those who confirmed their address, and those already invited.
 * Counts only; no address leaves the table here.
 */
export async function waitlistCounts(): Promise<{
  waiting: number;
  confirmed: number;
  invited: number;
}> {
  const [row] = await db
    .select({
      waiting: sql<number>`count(*)::int`,
      confirmed: sql<number>`count(${waitlistEntries.confirmedAt})::int`,
      invited: sql<number>`count(${waitlistEntries.invitedAt})::int`,
    })
    .from(waitlistEntries);
  return { waiting: row?.waiting ?? 0, confirmed: row?.confirmed ?? 0, invited: row?.invited ?? 0 };
}

/**
 * The people who have waited longest and may be invited: a confirmed address,
 * not invited yet. Marked in the same statement, and rows another press has
 * taken are skipped, so nobody is handed out twice.
 */
export function claimLongestWaitingQuery(count: number, now: Date = new Date()) {
  const next = db
    .select({ id: waitlistEntries.id })
    .from(waitlistEntries)
    .where(and(isNotNull(waitlistEntries.confirmedAt), isNull(waitlistEntries.invitedAt)))
    .orderBy(asc(waitlistEntries.confirmedAt))
    .limit(count)
    .for("update", { skipLocked: true });
  return db
    .update(waitlistEntries)
    .set({ invitedAt: now })
    .where(inArray(waitlistEntries.id, next))
    .returning({ id: waitlistEntries.id, email: waitlistEntries.email });
}

export async function claimLongestWaiting(
  count: number,
): Promise<Array<{ id: string; email: string }>> {
  return claimLongestWaitingQuery(count);
}

/** Their invitation did not go out: they keep their place. */
export async function putBackOnWaitlist(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.update(waitlistEntries).set({ invitedAt: null }).where(inArray(waitlistEntries.id, ids));
}
