/**
 * The person's choice of when a PRD item is built (R53), against a real
 * Postgres: one choice per item, kept beside the item's own changes, and
 * neither "Undo" nor an item reaching the file takes it away.
 *
 * Writes rows, so it runs only where it is pointed on purpose:
 * TEST_DATABASE_URL, or CI=true (`pnpm run test:db`).
 */
import assert from "node:assert/strict";

const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log("prd-order-db: SKIP, needs TEST_DATABASE_URL (or CI=true with DATABASE_URL).");
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { eq } = await import("drizzle-orm");
  const { db } = await import("../../src/db");
  const { users } = await import("../../src/db/schema/users");
  const q = await import("../../src/db/queries/prd-item-revisions");

  const [user] = await db
    .insert(users)
    .values({ email: `prd-order-${Date.now()}@example.test`, name: "Order" })
    .returning({ id: users.id });
  const where = { userId: user!.id, repoPath: "acme/shop", slug: "shop" };
  const kinds = async () =>
    (await q.listPrdItemRevisions(where)).map((r) => `${r.itemId} ${r.kind}`).sort();
  const choose = (itemId: string, choice: "pin" | "defer" | "skip" | null) =>
    q.choosePrdItemOrder({ ...where, itemId, title: `Title ${itemId}`, choice });
  try {
    await q.addPrdItemRevision({
      ...where,
      itemId: "R1",
      comment: "plainer",
      title: "Plain",
      body: "b",
    });
    await choose("R1", "defer");
    await choose("R1", "pin");
    await choose("R2", "skip");
    assert.deepEqual(await kinds(), ["R1 pin", "R1 reword", "R2 skip"], "one choice per item");

    // The choice is newer than the rewording: Undo still takes the rewording.
    assert.equal(await q.undoPrdItemRevision({ ...where, itemId: "R1" }), true);
    assert.deepEqual(await kinds(), ["R1 pin", "R2 skip"]);
    assert.equal(await q.undoPrdItemRevision({ ...where, itemId: "R1" }), false);
    await q.dropPrdItemRevisions({ ...where, itemId: "R1" });
    assert.deepEqual(await kinds(), ["R1 pin", "R2 skip"], "the file has it; the pin stays");

    await choose("R1", null);
    assert.deepEqual(await kinds(), ["R2 skip"], "left to Loki again");
  } finally {
    await db.delete(users).where(eq(users.id, user!.id));
  }
  console.log("prd-order-db: ok");
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
