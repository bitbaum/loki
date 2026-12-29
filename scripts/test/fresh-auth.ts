/**
 * Fresh authentication is a server stamp. The AccountKit session path uses
 * personSignedInFreshly: a fresh stamp passes, a stale one fails, a missing
 * one fails. A desktop-window handoff does not stamp. Sign-out clears it.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  FRESH_SIGN_IN_MS,
  personSignedInFreshly,
  setPersonSessionForTests,
} from "../../src/lib/session";
import {
  freshAuthHolds,
  interactiveSignInPath,
  stampFreshAuthAfterSignIn,
} from "../../src/lib/fresh-auth";
import { setCurrentSessionKeyForTests } from "../../src/lib/session-key";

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
  await check("a desktop-window handoff is not an interactive sign-in", () => {
    assert.equal(interactiveSignInPath("/loki/desktop-window"), false);
    assert.equal(interactiveSignInPath("/loki/token-session"), false);
    assert.equal(interactiveSignInPath("/sign-in/email"), true);
    assert.equal(interactiveSignInPath("/magic-link/verify"), true);
    assert.equal(interactiveSignInPath("/passkey/verify-authentication"), true);
    assert.equal(interactiveSignInPath("/callback/github"), true);
  });
  await check("setting a first password does not stamp", () => {
    const route = readFileSync("src/app/api/me/password/route.ts", "utf8");
    assert.equal(route.includes("stampFreshAuth"), false);
    assert.equal(route.includes("fresh-auth"), false);
  });
  await check("the desktop window does not stamp", () => {
    const plugin = readFileSync("src/lib/auth/shared/desktop-window-plugin.ts", "utf8");
    assert.equal(plugin.includes("stampFreshAuth"), false);
  });

  if (!process.env.DATABASE_URL) {
    console.log("fresh-auth: SKIP database checks (no DATABASE_URL)");
    return;
  }

  const { db } = await import("../../src/db");
  const { users } = await import("../../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const { stampFreshAuth, freshAuthAt, clearFreshAuth } = await import("../../src/lib/fresh-auth");
  const userId = randomUUID();
  await db.insert(users).values({ id: userId, email: `${userId}@example.test` });
  const sessionId = randomUUID();
  const key = `accountkit:${sessionId}`;
  setPersonSessionForTests(null);
  setCurrentSessionKeyForTests({ userId, sessionKey: key });
  try {
    await check("an AccountKit session with no stamp fails", async () => {
      assert.equal(await personSignedInFreshly(), false);
    });
    await check("an AccountKit session stamped just now passes", async () => {
      await stampFreshAuth(userId, key, new Date());
      assert.equal(await personSignedInFreshly(), true);
    });
    await check("an AccountKit session stamped too long ago fails", async () => {
      await stampFreshAuth(userId, key, new Date(Date.now() - FRESH_SIGN_IN_MS - 1000));
      assert.equal(await personSignedInFreshly(), false);
    });
    await check("another session's stamp does not count", async () => {
      await stampFreshAuth(userId, key, new Date());
      setCurrentSessionKeyForTests({ userId, sessionKey: `accountkit:${randomUUID()}` });
      assert.equal(await personSignedInFreshly(), false);
      setCurrentSessionKeyForTests({ userId, sessionKey: key });
    });
    await check("the desktop-window handoff does not stamp", async () => {
      await clearFreshAuth(userId, key);
      await stampFreshAuthAfterSignIn("/loki/desktop-window", userId, sessionId);
      assert.equal(await freshAuthAt(userId, key), null);
      assert.equal(await personSignedInFreshly(), false);
    });
    await check("a real password sign-in stamps", async () => {
      await stampFreshAuthAfterSignIn("/sign-in/email", userId, sessionId);
      assert.equal(await personSignedInFreshly(), true);
    });
    await check("sign-out clears the stamp", async () => {
      await clearFreshAuth(userId, key);
      assert.equal(await freshAuthAt(userId, key), null);
      assert.equal(await personSignedInFreshly(), false);
    });
  } finally {
    setCurrentSessionKeyForTests(null);
    setPersonSessionForTests(null);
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
