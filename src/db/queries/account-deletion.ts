/**
 * Reads and writes for the 30-day account deletion (lib/account/deletion is
 * the rules; PRD 6.12). Scheduling signs the person out of everything that
 * reads the account (their sessions end on the next request) and disconnects
 * Loki Desktop by revoking its tokens; undoing is signing in.
 */
import { and, eq, isNotNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { agentTokens } from "@/db/schema/agent-tokens";
import { users } from "@/db/schema/users";
import { DELETION_GRACE_DAYS } from "@/lib/account/deletion";
import { deleteUserAccount } from "./users";

export async function scheduleAccountDeletion(userId: string, now = new Date()): Promise<Date> {
  await db.transaction(async (tx) => {
    await tx.update(users).set({ deletionScheduledAt: now }).where(eq(users.id, userId));
    await tx.delete(agentTokens).where(eq(agentTokens.userId, userId));
  });
  return now;
}

/** True when there was a deletion to undo. */
export async function cancelAccountDeletion(userId: string): Promise<boolean> {
  const rows = await db
    .update(users)
    .set({ deletionScheduledAt: null })
    .where(and(eq(users.id, userId), isNotNull(users.deletionScheduledAt)))
    .returning({ id: users.id });
  return rows.length > 0;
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
