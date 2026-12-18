/**
 * The OrangeCat payment webhook, replayed against a real database (redesign
 * PRD 5.1, item R4: "an idempotent replay against a database").
 *
 * OrangeCat sends the settlement again when it gets no answer, so the same
 * payment can arrive twice. The first grants the pass; the second must
 * change nothing: no second grant in the ledger, no extra days. A later
 * payment (another settlement id) is a renewal and adds its days to the end.
 * A body with a wrong signature changes nothing at all.
 *
 * The route's own handler is called, signed the way OrangeCat signs. Nothing
 * outside the database is reached: the plan's AI key is not created without
 * its management key, which this test holds empty.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/orangecat-webhook-replay-db.ts
 */
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "orangecat-webhook-replay-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;
const SECRET = "shared-orangecat-webhook-secret-at-least-32ch";
process.env.ORANGECAT_WEBHOOK_SECRET = SECRET;
process.env.OPENROUTER_MANAGEMENT_KEY = "";

const DAY = 24 * 3_600_000;

async function main() {
  const { NextRequest } = await import("next/server");
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { eq, inArray } = await import("drizzle-orm");
  const { users } = await import("@/db/schema");
  const { ocBillingGrants } = await import("@/db/schema/billing-grants");
  const { POST } = await import("@/app/api/orangecat/entitlement/route");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const userId = world.accounts.client;
  const actorId = randomUUID();
  const first = `pi_replay_${randomUUID()}`;
  const second = `pi_replay_${randomUUID()}`;
  const before = await db.query.users.findFirst({ where: eq(users.id, userId) });
  assert.ok(before, "the fixture client exists");

  const send = (body: unknown, sign = true) => {
    const raw = JSON.stringify(body);
    const signature =
      "sha256=" +
      createHmac("sha256", sign ? SECRET : "another secret")
        .update(raw)
        .digest("hex");
    return POST(
      new NextRequest("http://loki.test/api/orangecat/entitlement", {
        method: "POST",
        body: raw,
        headers: { "content-type": "application/json", "x-orangecat-signature": signature },
      }),
    );
  };
  const me = async () => (await db.query.users.findFirst({ where: eq(users.id, userId) }))!;
  const grants = async () =>
    db
      .select()
      .from(ocBillingGrants)
      .where(inArray(ocBillingGrants.externalId, [first, second]));

  try {
    await db
      .update(users)
      .set({ orangecatActorId: actorId, plan: "free", planStatus: null, planExpiresAt: null })
      .where(eq(users.id, userId));
    const payment = {
      actorId,
      plan: "personal",
      externalId: first,
      periodDays: 30,
      amountBtc: "0.0005",
    };

    // ── A wrong signature: refused, and nothing changes ──────────────────────
    const forged = await send(payment, false);
    assert.equal(forged.status, 401);
    assert.equal((await me()).plan, "free");
    assert.equal((await grants()).length, 0);

    // ── The payment settles: the pass is granted for its days ────────────────
    const started = Date.now();
    const one = await send(payment);
    assert.equal(one.status, 200);
    const oneBody = (await one.json()) as { granted: boolean; plan?: string; expiresAt?: string };
    assert.equal(oneBody.granted, true);
    assert.equal(oneBody.plan, "personal");
    const afterOne = await me();
    assert.equal(afterOne.plan, "personal");
    assert.equal(afterOne.planStatus, "active");
    const end = afterOne.planExpiresAt!.getTime();
    assert.ok(Math.abs(end - (started + 30 * DAY)) < 60_000, "thirty days from the payment");
    assert.equal((await grants()).length, 1);

    // ── The same payment arrives again: nothing changes ──────────────────────
    for (let i = 0; i < 2; i++) {
      const again = await send(payment);
      assert.equal(again.status, 200, "a replay is answered, so OrangeCat stops sending it");
      assert.deepEqual(await again.json(), { ok: true, granted: false, deduped: true });
    }
    assert.equal((await grants()).length, 1, "one grant in the ledger, however often it arrives");
    assert.equal((await me()).planExpiresAt!.getTime(), end, "no extra days from a replay");

    // ── A later payment is a renewal: its days go on the end ────────────────
    const renew = await send({ ...payment, externalId: second });
    assert.equal(((await renew.json()) as { granted: boolean }).granted, true);
    assert.equal((await grants()).length, 2);
    const renewedEnd = (await me()).planExpiresAt!.getTime();
    assert.ok(
      Math.abs(renewedEnd - (end + 30 * DAY)) < 60_000,
      "thirty more days after the first thirty",
    );

    // ── A payment for nobody Loki knows: answered, nothing granted ───────────
    const stranger = await send({
      ...payment,
      actorId: randomUUID(),
      externalId: `pi_replay_${randomUUID()}`,
    });
    assert.deepEqual(await stranger.json(), { ok: true, granted: false, reason: "no-linked-user" });
  } finally {
    // Leave the scratch database as it was found.
    await db.delete(ocBillingGrants).where(inArray(ocBillingGrants.externalId, [first, second]));
    await db
      .update(users)
      .set({
        orangecatActorId: before!.orangecatActorId,
        plan: before!.plan,
        planStatus: before!.planStatus,
        planExpiresAt: before!.planExpiresAt,
      })
      .where(eq(users.id, userId));
  }
  console.log("orangecat-webhook-replay-db: ok");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
