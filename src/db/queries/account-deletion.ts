/**
 * Reads and writes for the 30-day account deletion (lib/account/deletion is
 * the rules; PRD 6.12). Asking for it ends every session, disconnects Loki
 * Desktop and takes the person's sites offline; signing in again undoes it.
 */
import { and, eq, inArray, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { db } from "@/db";
import { authSessions } from "@/db/schema/accountkit";
import { agentTokens } from "@/db/schema/agent-tokens";
import { ocBillingGrants } from "@/db/schema/billing-grants";
import { sites } from "@/db/schema/sites";
import { userProjects } from "@/db/schema/user-projects";
import { users } from "@/db/schema/users";
import { DELETION_GRACE_DAYS, paymentRecordsCutoff } from "@/lib/account/deletion";
import { deleteUserAccount } from "./users";

const siteIsTheirs = (userId: string) =>
  inArray(
    sites.projectId,
    db.select({ id: userProjects.id }).from(userProjects).where(eq(userProjects.userId, userId)),
  );

export async function scheduleAccountDeletion(userId: string, now = new Date()): Promise<Date> {
  await db.transaction(async (tx) => {
    await tx.update(users).set({ deletionScheduledAt: now }).where(eq(users.id, userId));
    await tx.delete(agentTokens).where(eq(agentTokens.userId, userId));
    // Every session, so that only a fresh sign-in can bring the account back.
    await tx.delete(authSessions).where(eq(authSessions.userId, userId));
    // Stamped with the same moment: that is how the undo knows which sites
    // this took offline, and leaves alone those that already were.
    await tx
      .update(sites)
      .set({ state: "offline", updatedAt: now })
      .where(and(siteIsTheirs(userId), eq(sites.state, "published")));
  });
  return now;
}

/** True when there was a deletion to undo. */
export async function cancelAccountDeletion(userId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ at: users.deletionScheduledAt })
      .from(users)
      .where(and(eq(users.id, userId), isNotNull(users.deletionScheduledAt)))
      .for("update");
    if (!row?.at) return false;
    await tx.update(users).set({ deletionScheduledAt: null }).where(eq(users.id, userId));
    await tx
      .update(sites)
      .set({ state: "published", updatedAt: new Date() })
      .where(
        and(
          siteIsTheirs(userId),
          eq(sites.state, "offline"),
          eq(sites.updatedAt, row.at),
          isNotNull(sites.publishedVersionId),
        ),
      );
    return true;
  });
}

/** Payments whose account is gone and whose time to be kept is over. */
export async function purgeOldPaymentRecords(now = new Date()): Promise<number> {
  const gone = await db
    .delete(ocBillingGrants)
    .where(
      and(isNull(ocBillingGrants.userId), lt(ocBillingGrants.createdAt, paymentRecordsCutoff(now))),
    )
    .returning({ id: ocBillingGrants.id });
  return gone.length;
}

/** Deletes every account whose 30 days are over. Returns how many. */
export async function purgeScheduledAccounts(now = new Date()): Promise<number> {
  const cut = new Date(now.getTime() - DELETION_GRACE_DAYS * 24 * 3_600_000);
  const due = await db
    .select({ id: users.id })
    .from(users)
    .where(and(isNotNull(users.deletionScheduledAt), lte(users.deletionScheduledAt, cut)));
  let done = 0;
  for (const { id } of due) {
    try {
      await deleteUserAccount(id);
      done += 1;
    } catch (e) {
      console.error(`[account-deletion] could not delete ${id}:`, (e as Error).message);
    }
  }
  return done;
}
