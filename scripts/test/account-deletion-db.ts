// The 30-day account deletion (PRD 6.12) against a scratch database:
// scheduling keeps the account and ends Desktop's tokens, signing in undoes
// it, and the purge removes only accounts whose 30 days are over.
// The database part runs only against a scratch database (TEST_DATABASE_URL).
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";
import {
  DELETION_GRACE_DAYS,
  deletionSentence,
  isDue,
  purgeAt,
} from "../../src/lib/account/deletion";

const DAY = 24 * 3_600_000;

async function main() {
  // The rules, without a database.
  const t0 = new Date("2026-12-14T10:00:00Z");
  assert.equal(purgeAt(t0).toISOString(), "2027-01-13T10:00:00.000Z");
  assert.equal(isDue(t0, new Date(t0.getTime() + 29 * DAY)), false);
  assert.equal(isDue(t0, new Date(t0.getTime() + 30 * DAY)), true);
  assert.equal(isDue(null, t0), false);
  assert.match(deletionSentence(t0), /deleted on 13 January 2027/);

  // The rest needs a scratch database, like inbox-load-db:
  //   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/account-deletion-db.ts
  const target = process.env.TEST_DATABASE_URL;
  if (!target || !isScratchDatabase(target)) {
    console.log(
      "account-deletion-db: rules ok; SKIP the database part — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
    );
    process.exit(0);
  }
  process.env.DATABASE_URL = target;
  const { eq } = await import("drizzle-orm");
  const { db } = await import("../../src/db");
  const { users } = await import("../../src/db/schema/users");
  const { ocBillingGrants } = await import("../../src/db/schema/billing-grants");
  const { agentTokens } = await import("../../src/db/schema/agent-tokens");
  const { cancelAccountDeletion, purgeScheduledAccounts, scheduleAccountDeletion } =
    await import("../../src/db/queries/account-deletion");

  const tag = `del-${Date.now()}`;
  const [fresh, old, kept] = await db
    .insert(users)
    .values([
      { email: `${tag}-fresh@example.test`, name: "Fresh" },
      { email: `${tag}-old@example.test`, name: "Old" },
      { email: `${tag}-kept@example.test`, name: "Kept" },
    ])
    .returning({ id: users.id });
  const ids = [fresh!.id, old!.id, kept!.id];
  try {
    await db.insert(agentTokens).values({
      token: `ck_${tag}`,
      label: "laptop",
      userId: fresh!.id,
    } as typeof agentTokens.$inferInsert);

    // Scheduling keeps the account, and Loki Desktop's tokens go.
    await scheduleAccountDeletion(fresh!.id);
    const row = await db.select().from(users).where(eq(users.id, fresh!.id));
    assert.ok(row[0]?.deletionScheduledAt, "the account stays, marked");
    const tokens = await db.select().from(agentTokens).where(eq(agentTokens.userId, fresh!.id));
    assert.equal(tokens.length, 0, "Desktop is disconnected");

    // Signing in undoes it; undoing twice says there was nothing to undo.
    assert.equal(await cancelAccountDeletion(fresh!.id), true);
    assert.equal(await cancelAccountDeletion(fresh!.id), false);

    // A payment outlives its account, without its person.
    await db.insert(ocBillingGrants).values({
      userId: old!.id,
      externalId: tag,
      plan: "pro",
      periodDays: 30,
      expiresAt: new Date(),
      amountBtc: "0.001",
    });

    // The purge: 31 days is over, 29 is not, never-scheduled is untouched.
    const now = new Date();
    await scheduleAccountDeletion(
      old!.id,
      new Date(now.getTime() - (DELETION_GRACE_DAYS + 1) * DAY),
    );
    await scheduleAccountDeletion(fresh!.id, new Date(now.getTime() - 29 * DAY));
    const deleted = await purgeScheduledAccounts(now);
    assert.ok(deleted >= 1);
    const left = await db.select({ id: users.id }).from(users);
    const leftIds = new Set(left.map((r) => r.id));
    assert.equal(leftIds.has(old!.id), false, "past 30 days: deleted");
    assert.equal(leftIds.has(fresh!.id), true, "29 days: still there");
    assert.equal(leftIds.has(kept!.id), true, "never scheduled: untouched");
    const [payment] = await db
      .select()
      .from(ocBillingGrants)
      .where(eq(ocBillingGrants.externalId, tag));
    assert.equal(payment?.userId, null, "the payment stays, without its person");
    assert.equal(payment?.amountBtc, "0.001");
  } finally {
    await db.delete(ocBillingGrants).where(eq(ocBillingGrants.externalId, tag));
    for (const id of ids) await db.delete(users).where(eq(users.id, id));
  }
  console.log("account-deletion-db: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
