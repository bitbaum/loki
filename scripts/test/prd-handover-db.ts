/**
 * The record of a handed-over PRD (R5.2) against a real Postgres: one open yes
 * per plan, one look at a time, taken back only by who gave it, and given
 * again after that.
 *
 * Writes rows, so it runs only where it is pointed on purpose:
 * TEST_DATABASE_URL, or CI=true (`pnpm run test:db`).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log("prd-handover-db: SKIP, needs TEST_DATABASE_URL (or CI=true with DATABASE_URL).");
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { eq } = await import("drizzle-orm");
  const { db } = await import("../../src/db");
  const { users } = await import("../../src/db/schema/users");
  const q = await import("../../src/db/queries/prd-handovers");
  const [user] = await db
    .insert(users)
    .values({ email: `prd-handover-${Date.now()}@example.test`, name: "Hand over" })
    .returning({ id: users.id });
  const plan = { userId: user!.id, projectId: randomUUID(), slug: "shop" };
  const yes = { ...plan, version: "2", versionWhen: null, tool: null, told: ["phase:1"] };
  try {
    const row = await q.openHandover(yes);
    assert.ok(row);
    assert.equal(await q.openHandover(yes), null, "one open yes per plan");

    const now = new Date();
    assert.equal((await q.claimHandover(row.id, now))?.id, row.id);
    assert.equal(await q.claimHandover(row.id, new Date(now.getTime() + 5_000)), null);
    assert.ok(await q.claimHandover(row.id, new Date(now.getTime() + 61_000)));

    await q.updateHandover(row.id, { attempts: { R1: 1 }, nowText: "R1 was started." });
    const read = await q.latestHandover(plan.projectId, "shop");
    assert.deepEqual([read?.attempts, read?.told], [{ R1: 1 }, ["phase:1"]]);

    assert.equal(await q.withdrawHandover({ ...plan, userId: randomUUID() }), false);
    assert.equal(await q.withdrawHandover(plan), true);
    assert.equal(await q.handoverStands(row.id), false);
    assert.equal(await q.claimHandover(row.id, new Date(now.getTime() + 200_000)), null);
    assert.ok(await q.openHandover(yes), "given again after it was taken back");
  } finally {
    await db.delete(users).where(eq(users.id, user!.id));
  }
  console.log("prd-handover-db: ok");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
