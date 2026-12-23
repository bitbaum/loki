/**
 * The metrics export's reads against a real database (redesign PRD 9.2,
 * R16): activity, sign-ups, paying accounts per plan and calls per AI vendor
 * come from the tables that record them; a plan granted by hand is not
 * counted as paying.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/admin-metrics-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "admin-metrics-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { eq, inArray, and } = await import("drizzle-orm");
  const { users } = await import("@/db/schema");
  const { aiUsage } = await import("@/db/schema/ai-usage");
  const { ocBillingGrants } = await import("@/db/schema/billing-grants");
  const { conversationMessages, conversations } = await import("@/db/schema/conversations");
  const { promptHistory } = await import("@/db/schema/prompt-history");
  const { loadAdminMetrics } = await import("@/lib/admin-metrics/load");
  const { loadUsageFacts } = await import("@/db/queries/usage-facts");
  const { validateExport } = await import("@/lib/admin-metrics/export");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const { owner, member } = world.accounts;
  const now = new Date();
  const DAY = 24 * 3_600_000;
  const period = {
    from: new Date(now.getTime() - 30 * DAY),
    to: new Date(now.getTime() + 60_000),
    now,
  };
  const TAG = "metrics-fixture";
  const emails = [`${TAG}-paying@fixture.invalid`, `${TAG}-granted@fixture.invalid`];
  const day = now.toISOString().slice(0, 10);

  const clean = async () => {
    await db.delete(promptHistory).where(inArray(promptHistory.userId, [owner, member]));
    await db.delete(conversations).where(inArray(conversations.userId, [owner, member]));
    await db.delete(users).where(inArray(users.email, emails));
    await db.delete(aiUsage).where(and(eq(aiUsage.day, day), eq(aiUsage.feature, TAG)));
  };
  await clean();
  try {
    const before = await loadAdminMetrics(period);
    assert.deepEqual(validateExport(before as unknown as Record<string, unknown>), []);

    // The owner sent a prompt two days ago; the member wrote to Loki ten days ago.
    await db.insert(promptHistory).values({
      userId: owner,
      projectKey: "fixture",
      projectPath: "/fixture",
      adapter: "claude",
      intent: "custom",
      dispatchedAt: new Date(now.getTime() - 2 * DAY),
    });
    const [thread] = await db
      .insert(conversations)
      .values({ userId: member, title: "Metrics fixture", channel: `${TAG}-${now.getTime()}` })
      .returning({ id: conversations.id });
    await db.insert(conversationMessages).values([
      {
        conversationId: thread!.id,
        role: "user",
        content: "hello",
        createdAt: new Date(now.getTime() - 10 * DAY),
      },
      // Loki's own reply is not a person being active.
      { conversationId: thread!.id, role: "assistant", content: "hi", createdAt: now },
    ]);
    // Two accounts made today, both on a paid plan: one with a settled pass,
    // one granted by hand.
    const made = await db
      .insert(users)
      .values(emails.map((email) => ({ email, name: TAG, plan: "pro" as const })))
      .returning({ id: users.id, email: users.email });
    const paying = made.find((u) => u.email === emails[0])!;
    await db.insert(ocBillingGrants).values({
      userId: paying.id,
      externalId: `${TAG}-${now.getTime()}`,
      plan: "pro",
      periodDays: 30,
      expiresAt: new Date(now.getTime() + 20 * DAY),
      amountBtc: "0.0005",
    });
    await db.insert(aiUsage).values({
      day,
      provider: "groq",
      model: "fixture-model",
      feature: TAG,
      tokens: 100,
      calls: 7,
    });

    const after = await loadAdminMetrics({ ...period, now: new Date() });
    const delta = (pick: (e: typeof after) => number | null | undefined) =>
      (pick(after) ?? 0) - (pick(before) ?? 0);

    assert.equal(
      delta((e) => e.users.active_1d),
      0,
      "nobody of these was active today",
    );
    assert.equal(
      delta((e) => e.users.active_7d),
      1,
      "the owner's prompt, two days ago",
    );
    assert.equal(
      delta((e) => e.users.active_30d),
      2,
      "and the member's message, ten days ago",
    );
    assert.equal(
      delta((e) => e.users.signups),
      2,
    );
    // Paying is a settled pass in force: the hand-granted plan is not revenue.
    assert.equal(
      delta((e) => e.revenue.customers_by_plan?.pro),
      1,
    );
    assert.ok(delta((e) => e.revenue.mrr_gross) >= 0);
    assert.equal(
      delta((e) => e.reliability.by_provider?.groq?.calls),
      7,
    );
    // The Numbers screen: the same acts, with who did them and never what they wrote.
    const facts = await loadUsageFacts();
    const did = (actor: string) => facts.use.filter((u) => u.actor === actor).map((u) => u.what);
    assert.ok(did(owner).includes("Gave a project a task"));
    assert.ok(did(member).includes("Wrote to Loki"));
    assert.equal(facts.people.find((p) => p.email === emails[0])?.via, "Email link");
    assert.doesNotMatch(JSON.stringify(facts.use), /hello/);
    // What is not recorded stays null with data in the tables too.
    assert.equal(after.revenue.mrr_net, null);
    assert.equal(after.ai_cost.total, null);
    assert.equal(after.budget, null);
  } finally {
    await clean();
  }
  console.log("admin-metrics-db: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
