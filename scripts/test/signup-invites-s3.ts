/**
 * Invites without friction (Skif DLE-24 S2/S3), the request-free half:
 * - S2: one normalizer, NFKC + lowercase (lib/email-normalize.ts), and its SQL.
 * - S3a: only the inbox-proven AccountKit endpoints may admit without a token.
 * - S3b: a live invite for another address leads to the confirm step, on
 *   AccountKit (refusalLocation) and on Auth.js (authJsSignInRedirect).
 * - S3c: Auth.js gives the invite back when its create fails.
 * - S7: the confirm step binds only a provider-verified address recorded
 *   server-side, never one from the request.
 * The database half is in signup-invites-db.ts.
 * Run: npx tsx scripts/test/signup-invites-s3.ts
 */
import assert from "node:assert/strict";
import { fakeDbState, installFakeDb } from "./lib/fake-db";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.DATABASE_POOL_URL;
delete process.env.LOKI_SIGNUPS_OPEN;

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

async function main() {
  const { normalizeEmail, emailMatchesSql } = await import("@/lib/email-normalize");
  const inv = await import("@/lib/auth/signup-invites");
  const plugin = await import("@/lib/auth/shared/signup-gate-plugin");
  const authjs = await import("@/lib/auth/authjs-signup-gate");
  const { db } = await import("@/db");
  const { users } = await import("@/db/schema");
  const { PgDialect } = await import("drizzle-orm/pg-core");

  await check("S2: NFKC + lowercase + trim, the same everywhere", () => {
    assert.equal(normalizeEmail(" ＡＬＩＣＥ@Example.COM "), "alice@example.com");
    assert.equal(normalizeEmail("ﬁ@x.ch"), "fi@x.ch");
    assert.equal(inv.normalizeInviteEmail("ＡＬＩＣＥ@example.com"), "alice@example.com");
    const q = new PgDialect().sqlToQuery(emailMatchesSql(users.email, "Ａ@x.ch"));
    assert.match(q.sql, /lower\(btrim\(normalize\("users"\."email", NFKC\)\)\) = \$1/);
    assert.deepEqual(q.params, ["a@x.ch"]);
  });

  await check("S2: no address lookup keeps a rule of its own (getUserByEmail, purge)", async () => {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const users = readFileSync("src/db/queries/users.ts", "utf8");
    assert.match(users, /getUserByEmail[\s\S]{0,120}emailMatchesSql\(users\.email, email\)/);
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
      });
    const plain = /lower\((?:b?trim\()?\$\{(?:users|authUsers|invitations)\.email\}/;
    const offenders = walk("src").filter((p) => plain.test(readFileSync(p, "utf8")));
    assert.deepEqual(offenders, [], "use emailMatchesSql / emailColumnsMatchSql");
  });

  await check("S3a: only a sign-in link or a mailed code proves the inbox", () => {
    for (const p of ["/magic-link/verify", "/sign-in/email-otp", "/email-otp/verify-email"])
      assert.ok(plugin.isInboxProvenPath(p), p);
    for (const p of ["/callback/github", "/oauth2/callback/orangecat", "/sign-up/email", undefined])
      assert.ok(!plugin.isInboxProvenPath(p), String(p));
  });

  await check("S3a: no token, not proven: refused before the database", async () => {
    const state = fakeDbState();
    installFakeDb(db, state);
    await assert.rejects(() => inv.admitNewAccount({ email: "a@x.ch", inviteToken: null }));
    assert.deepEqual(state.calls, []);
  });

  await check("S3a: no token, proven: the live invite for the address is taken", async () => {
    const state = fakeDbState({ updateRows: [{ id: "inv-1" }] });
    installFakeDb(db, state);
    const a = await inv.admitNewAccount({ email: "a@x.ch", inviteToken: null, emailProven: true });
    assert.deepEqual(a, { via: "invite", inviteId: "inv-1" });
  });

  await check("S3b: AccountKit sends a mismatch to the confirm step, else the waitlist", () => {
    assert.equal(
      plugin.refusalLocation({ code: plugin.INVITE_EMAIL_MISMATCH_CODE }),
      "/invite/confirm-email",
    );
    assert.equal(plugin.refusalLocation({ code: "SIGNUPS_PAUSED" }), "/waitlist?from=sign-in");
    const err = plugin.inviteEmailMismatchApiError();
    const body = (err as unknown as { body: Record<string, unknown> }).body;
    assert.equal(body.code, "INVITE_EMAIL_MISMATCH");
    assert.equal(body.email, undefined, "the address never travels to the browser");
  });

  await check("S7: an unverified provider address is never offered, nothing written", async () => {
    const state = fakeDbState({ updateRows: [{ id: "inv-1" }] });
    installFakeDb(db, state);
    assert.equal(await inv.offerInviteRebind(inv.newInviteToken(), "me@gh.com", false), false);
    assert.equal(await inv.offerInviteRebind("not-a-token", "me@gh.com", true), false);
    assert.deepEqual(state.calls, []);
  });

  await check("S7: the confirm step reads no address from the request", async () => {
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("src/app/api/invitations/rebind/route.ts", "utf8");
    const page = readFileSync("src/app/invite/confirm-email/page.tsx", "utf8");
    assert.doesNotMatch(
      route,
      /req\.(formData|json|text)\(|searchParams/,
      "route takes no address",
    );
    assert.doesNotMatch(page, /searchParams|name="email"/, "page takes no address");
  });

  await check("S3b: Auth.js sends a mismatch to the confirm step", async () => {
    const r = await authjs.authJsSignInRedirect(
      {
        user: { id: "41178744", email: "me@gh.com" },
        account: { type: "oauth", provider: "github" },
        hasSessionCookie: false,
      },
      {
        userExists: async () => false,
        inviteAdmits: async () => false,
        inviteForAnotherAddress: async () => true,
      },
      {},
    );
    assert.equal(r, "/invite/confirm-email");
  });

  await check("S3c: Auth.js gives the invite back when its create fails", async () => {
    const state = fakeDbState({ updateRows: [{ id: "inv-9" }] });
    installFakeDb(db, state);
    const adapter = {
      createUser: async () => {
        throw new Error("insert failed");
      },
    };
    const gated = authjs.gateAdapterCreateUser(adapter as never, {}, async () =>
      inv.newInviteToken(),
    );
    await assert.rejects(
      () => gated.createUser!({ id: "x", email: "a@x.ch", emailVerified: null }),
      /insert failed/,
    );
    const updates = state.calls.filter((c) => c.op === "update" && c.table === "invitations");
    assert.equal(updates.length, 2, "taken, then given back");
    assert.deepEqual(updates[1].values, { usedAt: null });
  });

  await check("N-S3c: Auth.js never drops a failed invite attach silently", async () => {
    const state = fakeDbState();
    installFakeDb(db, state);
    let tries = 0;
    const failing = async () => {
      tries += 1;
      throw new Error("connection reset");
    };
    assert.equal(await authjs.attachOrLog("inv-1", "user-1", failing), false);
    assert.equal(tries, 2, "one retry");
    const logged = state.calls.find((c) => c.op === "insert" && c.table === "debug_logs");
    assert.ok(logged, "a warning lands in debug_logs");
    assert.equal((logged!.values as { source: string }).source, "auth.invite-attach");
    const ok = fakeDbState();
    installFakeDb(db, ok);
    assert.equal(await authjs.attachOrLog("inv-1", "user-1", async () => true), true);
    assert.ok(!ok.calls.some((c) => c.op === "insert"), "nothing logged when attached");
    const src = (await import("node:fs")).readFileSync(
      "src/lib/auth/authjs-signup-gate.ts",
      "utf8",
    );
    assert.doesNotMatch(src, /markInviteUsedBy\([^)]*\)\.catch\(\(\) => \{\}\)/, "no swallow");
  });

  console.log(`\nsignup-invites-s3: ${passed} passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
