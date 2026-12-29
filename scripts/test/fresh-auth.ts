/**
 * Fresh authentication is a server stamp. The AccountKit session path uses
 * the same reader: a fresh stamp passes, a stale one fails, a missing one fails.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { FRESH_SIGN_IN_MS } from "../../src/lib/session";
import { freshAuthHolds } from "../../src/lib/fresh-auth";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

async function main() {
  const now = Date.now();
  await check("a fresh stamp passes", () => {
    assert.equal(freshAuthHolds(new Date(now - 60_000), now), true);
  });
  await check("a stale stamp fails", () => {
    assert.equal(freshAuthHolds(new Date(now - FRESH_SIGN_IN_MS - 1), now), false);
  });
  await check("a missing stamp fails", () => {
    assert.equal(freshAuthHolds(null, now), false);
  });

  if (!process.env.DATABASE_URL) {
    console.log("fresh-auth: SKIP database checks (no DATABASE_URL)");
    return;
  }

  const { db } = await import("../../src/db");
  const { users } = await import("../../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const { stampFreshAuth, freshAuthAt } = await import("../../src/lib/fresh-auth");
  const userId = randomUUID();
  await db.insert(users).values({ id: userId, email: `${userId}@example.test` });
  const key = `accountkit:${randomUUID()}`;
  try {
    await check("an AccountKit session with no stamp fails", async () => {
      assert.equal(freshAuthHolds(await freshAuthAt(userId, key)), false);
    });
    await check("an AccountKit session stamped just now passes", async () => {
      await stampFreshAuth(userId, key, new Date());
      assert.equal(freshAuthHolds(await freshAuthAt(userId, key)), true);
    });
    await check("an AccountKit session stamped too long ago fails", async () => {
      await stampFreshAuth(userId, key, new Date(Date.now() - FRESH_SIGN_IN_MS - 1000));
      assert.equal(freshAuthHolds(await freshAuthAt(userId, key)), false);
    });
    await check("another session's stamp does not count", async () => {
      await stampFreshAuth(userId, key, new Date());
      assert.equal(await freshAuthAt(userId, `accountkit:${randomUUID()}`), null);
    });
  } finally {
    await db.delete(users).where(eq(users.id, userId));
  }
  console.log(`fresh-auth: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
