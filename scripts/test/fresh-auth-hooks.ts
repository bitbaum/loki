/**
 * Fresh authentication through the real AccountKit sign-in and sign-out hooks,
 * the re-auth route, and the desktop-window handoff. The session is the cookie
 * those hooks issued, not a test seam.
 *
 * Run: npx tsx scripts/test/fresh-auth-hooks.ts
 */
import assert from "node:assert/strict";

const SITE = "https://loki.example.test";
Object.assign(process.env, {
  AUTH_URL: SITE,
  AUTH_RUNTIME: "accountkit",
  AUTH_SECRET: process.env.AUTH_SECRET || "synthetic-fresh-auth-hooks-secret-32ch",
  LOKI_SIGNUPS_OPEN: "true",
  // Email-code sign-in is offered in development, and in production when mail is configured.
  NODE_ENV: "development",
});

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log("fresh-auth-hooks: SKIP database checks (no DATABASE_URL)");
    return;
  }

  const { sharedAuth } = await import("../../src/lib/auth/shared/runtime");
  const { db } = await import("../../src/db");
  const { users, freshAuth } = await import("../../src/db/schema");
  const { eq } = await import("drizzle-orm");
  const { freshAuthAt } = await import("../../src/lib/fresh-auth");
  const { challengeOf, newDesktopVerifier } =
    await import("../../src/lib/machines/desktop-connect");
  const { grantDesktop, claimDesktop } = await import("../../src/db/queries/machine-pairings");

  const email = `hooks-${Date.now()}@example.test`;
  const password = "correct horse battery staple";
  let cookie = "";

  const remember = (res: Response) => {
    for (const value of res.headers.getSetCookie()) {
      const pair = value.split(";")[0] ?? "";
      const name = pair.slice(0, pair.indexOf("="));
      const rest = cookie.split("; ").filter((c) => c && !c.startsWith(`${name}=`));
      cookie = [...rest, pair].join("; ");
    }
  };

  const post = async (path: string, body: unknown) => {
    const res = await sharedAuth.POST(
      new Request(`${SITE}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SITE, cookie },
        body: JSON.stringify(body),
      }),
    );
    remember(res);
    return res;
  };

  const sessionOf = async () =>
    sharedAuth.getAuth().api.getSession({ headers: new Headers({ cookie }) });

  const signed = await post("/sign-up/email", { email, password, name: "Hooks" });
  assert.equal(signed.status, 200, await signed.clone().text());
  const opened = await sessionOf();
  const userId = opened?.user.id;
  const sessionId = opened?.session.id;
  assert.ok(userId && sessionId, "sign-up opened a session");

  try {
    await check("a real password sign-up stamps through the sign-in hook", async () => {
      assert.ok(await freshAuthAt(userId, `accountkit:${sessionId}`));
    });

    await check("sign-out clears the stamp through the sign-out hook", async () => {
      const out = await post("/sign-out", {});
      assert.equal(out.status, 200, await out.clone().text());
      assert.equal(await freshAuthAt(userId, `accountkit:${sessionId}`), null);
    });

    cookie = "";
    const again = await post("/sign-in/email", { email, password });
    assert.equal(again.status, 200, await again.clone().text());
    const signedIn = await sessionOf();
    assert.ok(signedIn?.session.id);
    await check("a real password sign-in stamps through the sign-in hook", async () => {
      assert.ok(await freshAuthAt(userId, `accountkit:${signedIn.session.id}`));
    });

    await check("re-auth stamps through the re-auth route", async () => {
      const { POST } = await import("../../src/app/api/account/reauth/route");
      const { NextRequest } = await import("next/server");
      const current = await sessionOf();
      assert.ok(current?.session.id);
      await db.delete(freshAuth).where(eq(freshAuth.userId, userId));
      const res = await POST(
        new NextRequest(`${SITE}/api/account/reauth`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie, origin: SITE },
          body: JSON.stringify({ password }),
        }),
      );
      assert.equal(res.status, 200, await res.clone().text());
      assert.ok(await freshAuthAt(userId, `accountkit:${current.session.id}`));
    });

    await check("a stale session cannot set a first password", async () => {
      const { POST } = await import("../../src/app/api/me/password/route");
      const { NextRequest } = await import("next/server");
      const { authAccounts } = await import("../../src/db/schema");
      await db.update(users).set({ passwordHash: null }).where(eq(users.id, userId));
      await db.delete(authAccounts).where(eq(authAccounts.userId, userId));
      await db.delete(freshAuth).where(eq(freshAuth.userId, userId));
      const res = await POST(
        new NextRequest(`${SITE}/api/me/password`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie, origin: SITE },
          body: JSON.stringify({ newPassword: "another horse battery" }),
        }),
      );
      assert.equal(res.status, 401);
      const [row] = await db
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, userId));
      assert.equal(row?.passwordHash ?? null, null);
    });

    await check("a fresh session can set a first password, and that does not stamp", async () => {
      const { POST } = await import("../../src/app/api/me/password/route");
      const { NextRequest } = await import("next/server");
      const { stampFreshAuth } = await import("../../src/lib/fresh-auth");
      const current = await sessionOf();
      assert.ok(current?.session.id);
      await stampFreshAuth(userId, `accountkit:${current.session.id}`);
      const before = await freshAuthAt(userId, `accountkit:${current.session.id}`);
      const res = await POST(
        new NextRequest(`${SITE}/api/me/password`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie, origin: SITE },
          body: JSON.stringify({ newPassword: "another horse battery" }),
        }),
      );
      assert.equal(res.status, 200, await res.clone().text());
      const after = await freshAuthAt(userId, `accountkit:${current.session.id}`);
      assert.equal(after?.getTime(), before?.getTime());
    });

    await check("an email code is a real sign-in and stamps", async () => {
      await post("/sign-out", {});
      cookie = "";
      const otp = "123456";
      const { createHash } = await import("node:crypto");
      const hashed = createHash("sha256").update(otp).digest("base64url");
      const { authVerifications } = await import("../../src/db/schema");
      await db.insert(authVerifications).values({
        id: `otp-${Date.now()}`,
        identifier: `sign-in-otp-${email}`,
        value: `${hashed}:0`,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      });
      const coded = await post("/sign-in/email-otp", { email, otp });
      assert.equal(coded.status, 200, await coded.clone().text());
      const after = await sessionOf();
      assert.ok(after?.session.id);
      assert.ok(await freshAuthAt(userId, `accountkit:${after.session.id}`));
    });

    await check("the desktop-window handoff does not stamp", async () => {
      const current = await sessionOf();
      assert.ok(current?.session.id);
      await db.delete(freshAuth).where(eq(freshAuth.userId, userId));
      const verifier = newDesktopVerifier();
      const grant = await grantDesktop(challengeOf(verifier), "hooks", userId);
      assert.ok(grant);
      const claimed = await claimDesktop(grant, verifier);
      assert.ok(claimed?.window);
      const openedWindow = await sharedAuth.GET(
        new Request(`${SITE}/api/auth/loki/desktop-window?code=${claimed.window}`, {
          headers: { origin: SITE },
          redirect: "manual",
        }),
      );
      remember(openedWindow);
      const windowSession = await sessionOf();
      assert.ok(windowSession?.session.id, "the window opened a session");
      assert.equal(await freshAuthAt(userId, `accountkit:${windowSession.session.id}`), null);
    });

    await check(
      "a stale session plus a handoff cannot add a passkey, change the email, or gain a stamp",
      async () => {
        const windowSession = await sessionOf();
        assert.ok(windowSession?.session.id, "the handoff session is still open");
        await db.delete(freshAuth).where(eq(freshAuth.userId, userId));
        const passkey = await sharedAuth.GET(
          new Request(`${SITE}/api/auth/passkey/generate-register-options`, {
            headers: { origin: SITE, cookie },
          }),
        );
        assert.equal(passkey.status, 403, await passkey.clone().text());
        const emailChange = await post("/change-email", { newEmail: "hooks-next@example.test" });
        assert.equal(emailChange.status, 403, await emailChange.clone().text());
        assert.equal(await freshAuthAt(userId, `accountkit:${windowSession.session.id}`), null);
      },
    );

    await check("a stale session cannot link an OAuth provider", async () => {
      const current = await sessionOf();
      assert.ok(current?.session.id);
      await db.delete(freshAuth).where(eq(freshAuth.userId, userId));
      const refused = await post("/link-social", {
        provider: "github",
        callbackURL: "/",
        disableRedirect: true,
      });
      assert.equal(refused.status, 403, await refused.clone().text());
    });
  } finally {
    await db
      .delete(users)
      .where(eq(users.id, userId))
      .catch(() => {});
  }
  console.log(`fresh-auth-hooks: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
