/**
 * Re-auth checks AccountKit's credential. After a reset, the old password
 * fails even when Loki's users.password_hash still holds it.
 *
 * Run: npx tsx scripts/test/fresh-auth-reauth.ts
 */
import assert from "node:assert/strict";

const SITE = "https://loki.example.test";
Object.assign(process.env, {
  AUTH_URL: SITE,
  AUTH_RUNTIME: "accountkit",
  AUTH_SECRET: process.env.AUTH_SECRET || "synthetic-fresh-auth-reauth-secret-32ch",
  LOKI_SIGNUPS_OPEN: "true",
});

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

async function main() {
  await check("the re-auth route asks AccountKit, not users.password_hash", async () => {
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("src/app/api/account/reauth/route.ts", "utf8");
    assert.match(route, /accountKitPasswordMatches/);
    assert.match(route, /sharedRuntimeEnabled\(\)/);
  });

  if (!process.env.DATABASE_URL) {
    console.log("fresh-auth-reauth: SKIP database checks (no DATABASE_URL)");
    return;
  }

  const { sharedAuth } = await import("../../src/lib/auth/shared/runtime");
  const { db } = await import("../../src/db");
  const { users, authAccounts } = await import("../../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const { hashPassword, verifyPassword } = await import("../../src/lib/password");
  const { hashPassword: hashAccountKit } = await import("better-auth/crypto");
  const { accountKitPasswordMatches } = await import("../../src/lib/account-reauth");

  const email = `reauth-${Date.now()}@example.test`;
  const oldPassword = "correct horse battery staple";
  const newPassword = "a different horse battery staple";
  let cookie = "";
  const post = async (path: string, body: unknown) => {
    const res = await sharedAuth.POST(
      new Request(`${SITE}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SITE, cookie },
        body: JSON.stringify(body),
      }),
    );
    for (const value of res.headers.getSetCookie()) {
      const pair = value.split(";")[0] ?? "";
      const name = pair.slice(0, pair.indexOf("="));
      const rest = cookie.split("; ").filter((c) => c && !c.startsWith(`${name}=`));
      cookie = [...rest, pair].join("; ");
    }
    return res;
  };

  const signed = await post("/sign-up/email", {
    email,
    password: oldPassword,
    name: "Reauth",
  });
  assert.equal(signed.status, 200, await signed.text());
  const session = await sharedAuth.getAuth().api.getSession({ headers: new Headers({ cookie }) });
  const userId = session?.user.id;
  assert.ok(userId, "sign-up opened a session");

  try {
    await check("the current AccountKit password matches", async () => {
      assert.equal(await accountKitPasswordMatches(new Headers({ cookie }), oldPassword), true);
    });

    const oldHash = await hashPassword(oldPassword);
    await db.update(users).set({ passwordHash: oldHash }).where(eq(users.id, userId));
    await db
      .update(authAccounts)
      .set({ password: await hashAccountKit(newPassword) })
      .where(eq(authAccounts.userId, userId));

    await check(
      "after a reset the old password fails, even if users.password_hash still has it",
      async () => {
        assert.equal(await verifyPassword(oldPassword, oldHash), true);
        assert.equal(await accountKitPasswordMatches(new Headers({ cookie }), oldPassword), false);
      },
    );
    await check("after a reset the new AccountKit password matches", async () => {
      assert.equal(await accountKitPasswordMatches(new Headers({ cookie }), newPassword), true);
    });
  } finally {
    await db
      .delete(users)
      .where(eq(users.id, userId))
      .catch(() => {});
  }
  console.log(`fresh-auth-reauth: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
