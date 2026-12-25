/**
 * Invite-only account creation (src/lib/auth/signup-invites.ts), on every
 * path that can make an account, while sign-ups are closed:
 *
 * - the rule itself: a token AND the invited address; used, revoked, expired,
 *   another address, a legacy open link and a non-token are all refused;
 * - the one UPDATE that takes an invitation matches all five conditions (its
 *   SQL is read here; the real-Postgres run, races included, is
 *   signup-invites-db.ts);
 * - per path: blocked without an invitation, let in with one, refused when the
 *   invitation does not take: register, createUser, invitation accept,
 *   AccountKit's user-create write (real better-auth), Auth.js's adapter,
 *   OrangeCat's first sign-in;
 * - the invitations API: operator only, an address required, the link MAILED
 *   and never returned, the lookup sets the httpOnly invite cookie;
 * - no OAuth provider links to an account by email (src/auth.ts).
 *
 * Run: npx tsx scripts/test/signup-invites.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDbState, installFakeDb, type FakeDbState } from "./lib/fake-db";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.DATABASE_POOL_URL;
delete process.env.RESEND_API_KEY;
delete process.env.LOKI_SIGNUPS_OPEN;

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const NEW_ID = "11111111-1111-4111-8111-111111111111";
const INVITE_ID = "22222222-2222-4222-8222-222222222222";
const EMAIL = "invited@example.com";

console.log("signup-invites:");

async function main() {
  const inv = await import("@/lib/auth/signup-invites");
  const gate = await import("@/lib/auth/signup-gate");
  const { db } = await import("@/db");

  const TOKEN = inv.newInviteToken();
  const hour = 3600_000;
  const now = new Date("2026-12-07T10:00:00Z");
  const row = (over: Partial<import("@/lib/auth/signup-invites").InviteRow> = {}) => ({
    id: INVITE_ID,
    email: EMAIL,
    expiresAt: new Date(now.getTime() + hour),
    usedAt: null,
    revokedAt: null,
    ...over,
  });

  // ── The rule ───────────────────────────────────────────────────────────
  await check("a token is 32 random bytes, base64url, and only its hash is kept", () => {
    assert.match(TOKEN, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(inv.newInviteToken(), TOKEN);
    assert.match(inv.hashInviteToken(TOKEN), /^[0-9a-f]{64}$/);
    assert.notEqual(inv.hashInviteToken(TOKEN), TOKEN);
    assert.equal(inv.looksLikeInviteToken("abc"), false);
    assert.equal(inv.looksLikeInviteToken("x".repeat(43) + "'; drop"), false);
  });

  await check("72 hours", () => {
    assert.equal(inv.SIGNUP_INVITE_TTL_MS, 72 * hour);
  });

  await check("valid: the invited address only, case and space aside", () => {
    assert.equal(inv.inviteState(row(), now), "valid");
    assert.equal(inv.inviteAdmits(row(), EMAIL, now), true);
    assert.equal(inv.inviteAdmits(row(), "  Invited@Example.COM ", now), true);
  });

  await check("refused: used, revoked, expired, another address, open link, placeholder", () => {
    assert.equal(inv.inviteState(row({ usedAt: now }), now), "used");
    assert.equal(inv.inviteState(row({ revokedAt: now }), now), "revoked");
    assert.equal(inv.inviteState(row({ expiresAt: now }), now), "expired");
    assert.equal(inv.inviteState(null, now), "missing");
    assert.equal(inv.inviteState(row({ email: null }), now), "missing", "legacy open link");
    assert.equal(inv.inviteAdmits(row({ usedAt: now }), EMAIL, now), false);
    assert.equal(inv.inviteAdmits(row({ expiresAt: now }), EMAIL, now), false);
    assert.equal(inv.inviteAdmits(row({ revokedAt: now }), EMAIL, now), false);
    assert.equal(inv.inviteAdmits(row(), "other@example.com", now), false);
    assert.equal(inv.inviteAdmits(row(), "x@privaterelay.invalid", now), false);
    assert.equal(inv.inviteAdmits(row(), null, now), false);
  });

  await check("the invite cookie is read from a Cookie header, and only a token", () => {
    assert.equal(inv.inviteTokenFromCookieHeader(`a=1; ${inv.INVITE_COOKIE}=${TOKEN}; b=2`), TOKEN);
    assert.equal(inv.inviteTokenFromCookieHeader(`${inv.INVITE_COOKIE}=nope`), null);
    assert.equal(inv.inviteTokenFromCookieHeader(null), null);
    const opts = inv.inviteCookieOptions(new Date(now.getTime() + hour));
    assert.equal(opts.httpOnly, true);
    assert.equal(opts.sameSite, "lax");
  });

  await check("taking an invitation is ONE update with all five conditions", () => {
    const q = inv
      .consumeInviteStatement(db, { rawToken: TOKEN, email: "Invited@Example.com" }, now)
      .toSQL();
    assert.match(q.sql, /^update "invitations" set "used_at" = \$1/);
    for (const part of [
      /"token_hash" = \$\d/,
      /lower\(btrim\(normalize\("invitations"\."email", NFKC\)\)\) = \$\d/,
      /"used_at" is null or \("invitations"\."used_by" is null and "invitations"\."used_at" < \$\d and not exists \(select 1 from "users" where lower\(btrim\(normalize\("users"\."email", NFKC\)\)\) = lower\(btrim\(normalize\("invitations"\."email", NFKC\)\)\)\)\)/,
      /"revoked_at" is null/,
      /"expires_at" > \$\d/,
      /returning "id"/,
    ])
      assert.match(q.sql, part);
    assert.ok(q.params.includes(inv.hashInviteToken(TOKEN)), "matched by hash");
    assert.ok(!q.params.includes(TOKEN), "the raw token never reaches the database");
    assert.ok(q.params.includes(EMAIL), "the address, normalized");
  });

  let state: FakeDbState = fakeDbState();
  const fresh = (over: Partial<FakeDbState> = {}) => {
    state = fakeDbState(over);
    installFakeDb(db, state);
    return state;
  };
  const took = () => state.calls.some((c) => c.op === "update" && c.table === "invitations");
  const inserted = (table = "users") =>
    state.calls.some((c) => c.op === "insert" && c.table === table);

  await check("admitNewAccount: closed, no token or no address: refused, no database", async () => {
    fresh();
    await assert.rejects(
      () => inv.admitNewAccount({ email: EMAIL, inviteToken: null }),
      gate.SignupsPausedError,
    );
    await assert.rejects(
      () => inv.admitNewAccount({ email: null, inviteToken: TOKEN }),
      gate.SignupsPausedError,
    );
    await assert.rejects(
      () => inv.admitNewAccount({ email: EMAIL, inviteToken: "abc" }),
      gate.SignupsPausedError,
    );
    assert.deepEqual(state.calls, []);
  });
  await check(
    "admitNewAccount: the update takes nothing (used/expired/other address/race): refused",
    async () => {
      fresh({ updateRows: [] });
      await assert.rejects(
        () => inv.admitNewAccount({ email: EMAIL, inviteToken: TOKEN }),
        gate.SignupsPausedError,
      );
      assert.ok(took());
    },
  );
  await check("admitNewAccount: the update takes it: admitted by that invitation", async () => {
    fresh({ updateRows: [{ id: INVITE_ID }] });
    assert.deepEqual(await inv.admitNewAccount({ email: EMAIL, inviteToken: TOKEN }), {
      via: "invite",
      inviteId: INVITE_ID,
    });
  });
  await check("admitNewAccount: open: admitted, nothing taken", async () => {
    fresh();
    assert.deepEqual(
      await inv.admitNewAccount({ email: EMAIL, inviteToken: null }, undefined, {
        LOKI_SIGNUPS_OPEN: "true",
      }),
      { via: "open" },
    );
    assert.deepEqual(state.calls, []);
  });

  // ── POST /api/auth/register ─────────────────────────────────────────────
  const register = await import("@/app/api/auth/register/route");
  const registerReq = (body: Record<string, unknown>, cookie?: string) =>
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.7",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify({
        name: "Invited One",
        email: EMAIL,
        password: "Sup3r-secret-pass!",
        ...body,
      }),
    });
  await check("register: no invitation: the generic 403, no database", async () => {
    fresh();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await register.POST(registerReq({}) as any);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, gate.SIGNUPS_PAUSED_CODE);
    assert.deepEqual(state.calls, []);
  });
  await check(
    "register: an invitation that does not take: the generic 403, nobody made",
    async () => {
      fresh({ updateRows: [] });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await register.POST(registerReq({ invite: TOKEN }) as any);
      assert.equal(res.status, 403);
      assert.ok(!inserted());
    },
  );
  await check(
    "register (S1): closed, the invitation is asked BEFORE the address is looked up",
    async () => {
      // A token-shaped string that admits nothing: refused, and no user lookup.
      fresh({ selectRows: [] });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await register.POST(registerReq({ invite: TOKEN }) as any);
      assert.equal(res.status, 403);
      assert.ok(!state.calls.some((c) => c.op === "findFirst"), "no existence lookup");
    },
  );
  await check("register (S1): an address with an account reads like a new one", async () => {
    fresh({
      selectRows: [row({ expiresAt: new Date(Date.now() + hour) })],
      findFirst: { users: { id: NEW_ID } },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await register.POST(registerReq({ invite: TOKEN }) as any);
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { ok: true }, "the same body a new address gets");
    assert.ok(!took() && !inserted(), "nothing taken, nobody made");
  });
  await check("register (N-S1): a taken address does the same password-hash work", async () => {
    // Order in the source: the hash is computed before the address is looked up.
    const src = readFileSync("src/app/api/auth/register/route.ts", "utf8");
    const hash = src.indexOf("await hashPassword(password)");
    const lookup = src.indexOf("await getUserByEmail(email)");
    assert.ok(hash > 0 && lookup > hash, "hash before lookup");
    assert.equal(src.match(/hashPassword\(/g)?.length, 1, "one hash, shared by both branches");
    // And in time: the taken-address answer costs at least most of one hash.
    // The baseline is a WARM hash, the fastest of three: the first hash of a
    // process pays one-off costs, and timing it alone made a correct route
    // fail on a busy CI machine (68.5ms answer vs a 150.9ms cold hash).
    const { hashPassword } = await import("@/lib/password");
    await hashPassword("warm-up-pass-123!");
    // Timed before AND after the answer: a shared machine that got faster in
    // between made a correct route fail again (52.3ms vs 125.4ms, 25 Dec 2026).
    let oneHash = Infinity;
    const timeHashes = async () => {
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        await hashPassword("Sup3r-secret-pass!");
        oneHash = Math.min(oneHash, performance.now() - t0);
      }
    };
    await timeHashes();
    fresh({
      selectRows: [row({ expiresAt: new Date(Date.now() + hour) })],
      findFirst: { users: { id: NEW_ID } },
    });
    const t1 = performance.now();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await register.POST(registerReq({ invite: TOKEN }) as any);
    const taken = performance.now() - t1;
    await timeHashes();
    assert.ok(
      taken >= oneHash * 0.5,
      `taken-address answer ${taken.toFixed(1)}ms vs one hash ${oneHash.toFixed(1)}ms`,
    );
  });
  await check("register: a valid invitation (body or cookie): the account is made", async () => {
    for (const [body, cookie] of [
      [{ invite: TOKEN }, undefined],
      [{}, `${inv.INVITE_COOKIE}=${TOKEN}`],
    ] as const) {
      fresh({
        selectRows: [row({ expiresAt: new Date(Date.now() + hour) })],
        updateRows: [{ id: INVITE_ID }],
        insertRows: [{ id: NEW_ID }],
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await register.POST(registerReq(body, cookie) as any);
      assert.equal(res.status, 201);
      assert.ok(took() && inserted());
      const tx = state.calls.findIndex((c) => c.op === "transaction");
      const take = state.calls.findIndex((c) => c.op === "update" && c.table === "invitations");
      const ins = state.calls.findIndex((c) => c.op === "insert" && c.table === "users");
      assert.ok(
        tx >= 0 && tx < take && take < ins,
        "taken and inserted in one transaction, in that order",
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 200)); // fire-and-forget mails
  });

  // ── createUser ──────────────────────────────────────────────────────────
  const { createUser } = await import("@/db/queries/users");
  await check(
    "createUser: no token: refused before the database; with one: taken, then made",
    async () => {
      fresh();
      await assert.rejects(
        () => createUser({ name: "x", email: EMAIL, passwordHash: "h" }),
        gate.SignupsPausedError,
      );
      assert.deepEqual(state.calls, []);
      fresh({ updateRows: [{ id: INVITE_ID }], insertRows: [{ id: NEW_ID }] });
      assert.deepEqual(
        await createUser({ name: "x", email: EMAIL, passwordHash: "h", inviteToken: TOKEN }),
        {
          id: NEW_ID,
        },
      );
      const values = state.calls.find((c) => c.op === "insert" && c.table === "users")?.values as {
        email: string;
        emailVerified?: Date;
      };
      assert.equal(values.email, EMAIL);
      assert.ok(values.emailVerified instanceof Date, "the invitation came to this address");
    },
  );

  // ── Invitation accept ───────────────────────────────────────────────────
  const { acceptInvitation } = await import("@/db/queries/invitations");
  await check("accept: used / expired / revoked / unknown: an error, nobody made", async () => {
    for (const r of [
      row({ usedAt: now }),
      row({ expiresAt: new Date(0) }),
      row({ revokedAt: now }),
    ]) {
      fresh({ selectRows: [r] });
      const out = await acceptInvitation(TOKEN, "Name", "hash");
      assert.ok("error" in out);
      assert.ok(!inserted());
    }
    fresh({ selectRows: [] });
    assert.ok("error" in (await acceptInvitation(TOKEN, "Name", "hash")));
  });
  await check("accept: valid, but the take loses a race: an error, nobody made", async () => {
    fresh({
      selectRows: (n) => (n === 0 ? [row({ expiresAt: new Date(Date.now() + hour) })] : []),
      updateRows: [],
    });
    assert.ok("error" in (await acceptInvitation(TOKEN, "Name", "hash")));
    assert.ok(!inserted());
  });
  await check(
    "accept: valid: the account gets the INVITED address, in one transaction",
    async () => {
      fresh({
        selectRows: (n) => (n === 0 ? [row({ expiresAt: new Date(Date.now() + hour) })] : []),
        updateRows: [{ id: INVITE_ID }],
        insertRows: [{ id: NEW_ID }],
        findFirst: { orgs: { id: "org" } },
      });
      const out = await acceptInvitation(TOKEN, "Name", "hash");
      assert.deepEqual(out, { userId: NEW_ID });
      const values = state.calls.find((c) => c.op === "insert" && c.table === "users")?.values as {
        email: string;
      };
      assert.equal(values.email, EMAIL);
      assert.ok(state.calls.some((c) => c.op === "transaction"));
    },
  );
  await check("accept route: the body cannot choose another address", () => {
    const src = readFileSync("src/app/api/invitations/[token]/accept/route.ts", "utf8");
    assert.doesNotMatch(src, /email: z\./, "no email field in the accept body");
  });

  // ── AccountKit's user-create write, in a real better-auth ──────────────
  const { betterAuth } = await import("better-auth");
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  const { lokiSignupGate } = await import("@/lib/auth/shared/signup-gate-plugin");
  const BASE = "http://localhost:3000";
  const makeAuth = () => {
    const store: Record<string, Record<string, unknown>[]> = {
      user: [],
      session: [],
      account: [],
      verification: [],
    };
    const auth = betterAuth({
      baseURL: BASE,
      secret: "test-secret-test-secret-test-secret-0123",
      database: memoryAdapter(store),
      rateLimit: { enabled: false },
      emailAndPassword: { enabled: true, autoSignIn: false },
      plugins: [lokiSignupGate({})],
    });
    return { auth, store };
  };
  const signUp = (auth: ReturnType<typeof makeAuth>["auth"], email: string, cookie?: string) =>
    auth.handler(
      new Request(`${BASE}/api/auth/sign-up/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: BASE,
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify({ email, password: "correct horse battery staple", name: "N" }),
      }),
    );
  const valid = () => [row({ expiresAt: new Date(Date.now() + hour) })];
  await check("AccountKit: no invite cookie: refused, nobody made, no lookup", async () => {
    fresh();
    const { auth, store } = makeAuth();
    const res = await signUp(auth, EMAIL);
    assert.equal(res.status, 403);
    assert.equal(store.user.length, 0);
    assert.deepEqual(state.calls, []);
  });
  await check("AccountKit: cookie for ANOTHER address: refused, nobody made", async () => {
    fresh({ selectRows: valid(), updateRows: [] });
    const { auth, store } = makeAuth();
    const res = await signUp(auth, "other@example.com", `${inv.INVITE_COOKIE}=${TOKEN}`);
    assert.equal(res.status, 403);
    assert.equal(store.user.length, 0);
  });
  await check(
    "AccountKit: cookie whose invitation no longer takes (used/expired): refused",
    async () => {
      fresh({ selectRows: valid(), updateRows: [] });
      const { auth, store } = makeAuth();
      const res = await signUp(auth, EMAIL, `${inv.INVITE_COOKIE}=${TOKEN}`);
      // The write refuses (403); better-auth may answer its generic duplicate
      // reply instead (200, no person) so the refusal tells nothing. Either way:
      assert.ok([200, 403].includes(res.status));
      assert.equal(store.user.length, 0, "nobody made");
      assert.equal(store.session.length, 0, "no session");
      assert.ok(took(), "the write itself asked");
    },
  );
  await check(
    "AccountKit: a valid invite cookie for the address: the person is made, invitation taken",
    async () => {
      fresh({ selectRows: valid(), updateRows: [{ id: INVITE_ID }] });
      const { auth, store } = makeAuth();
      const res = await signUp(auth, EMAIL, `${inv.INVITE_COOKIE}=${TOKEN}`);
      assert.equal(res.status, 200);
      assert.equal(store.user.length, 1);
      assert.ok(took());
    },
  );

  // ── AccountKit's Loki-row backstop ─────────────────────────────────────
  const { ensureLokiUser } = await import("@/lib/auth/shared/accounts");
  const created = {
    userId: NEW_ID,
    providerId: "session",
    accountId: NEW_ID,
    tokens: {
      accessToken: null,
      refreshToken: null,
      idToken: null,
      accessTokenExpiresAt: null,
      scope: null,
    },
  };
  const sharedRow = (n: number) => (n === 0 ? [] : [{ email: EMAIL, name: "N", verified: true }]);
  await check(
    "backstop: no invitation taken for this person: no Loki row (rolled back)",
    async () => {
      fresh({ selectRows: sharedRow, updateRows: [] });
      await ensureLokiUser(created);
      assert.ok(took(), "it asked");
      assert.ok(!state.calls.some((c) => c.op === "insert" && c.table === "orgs"), "no bootstrap");
    },
  );
  await check(
    "backstop: an invitation just taken for this address: the Loki row is made",
    async () => {
      fresh({
        selectRows: sharedRow,
        updateRows: [{ id: INVITE_ID }],
        insertRows: [{ id: "org" }],
      });
      await ensureLokiUser(created);
      assert.ok(inserted());
      assert.ok(took());
    },
  );

  // ── Auth.js's adapter ──────────────────────────────────────────────────
  const authjs = await import("@/lib/auth/authjs-signup-gate");
  await check(
    "Auth.js adapter: no token refused; a token that takes admits and records the person",
    async () => {
      let made = 0;
      const adapter = { createUser: async (u: { id: string }) => (made++, { ...u, id: NEW_ID }) };
      fresh();
      const none = authjs.gateAdapterCreateUser(adapter as never, {}, async () => null);
      await assert.rejects(
        () => none.createUser!({ id: "x", email: EMAIL, emailVerified: null }),
        gate.SignupsPausedError,
      );
      fresh({ updateRows: [] });
      const lost = authjs.gateAdapterCreateUser(adapter as never, {}, async () => TOKEN);
      await assert.rejects(
        () => lost.createUser!({ id: "x", email: EMAIL, emailVerified: null }),
        gate.SignupsPausedError,
      );
      assert.equal(made, 0);
      fresh({ updateRows: [{ id: INVITE_ID }] });
      const ok = authjs.gateAdapterCreateUser(adapter as never, {}, async () => TOKEN);
      await ok.createUser!({ id: "x", email: EMAIL, emailVerified: null });
      assert.equal(made, 1);
      assert.equal(
        state.calls.filter((c) => c.op === "update" && c.table === "invitations").length,
        2,
        "taken, then used_by recorded",
      );
    },
  );

  // ── OrangeCat's first sign-in (no request: no cookie) ─────────────────
  const { orangecatUserStore } = await import("@/lib/auth/orangecat-store");
  await check("OrangeCat: no invite cookie: a first sign-in makes nobody", async () => {
    fresh();
    await assert.rejects(
      () =>
        orangecatUserStore.insert({ orangecatSub: NEW_ID, email: EMAIL, name: "N", image: null }),
      gate.SignupsPausedError,
    );
    assert.ok(!inserted());
  });

  // ── No provider links to an account by email ───────────────────────────
  await check(
    "Auth.js: no provider links by email; a profile backfill needs the linked account",
    () => {
      const src = readFileSync("src/auth.ts", "utf8");
      assert.doesNotMatch(src, /allowDangerousEmailAccountLinking: true/);
      assert.match(src, /existingUser && user\.id === existingUser\.id/);
    },
  );
  await check("AccountKit: implicit linking stays off in the runtime it is built on", () => {
    const pkg = readFileSync("node_modules/@bitbaum/accountkit/dist/auth/server.js", "utf8");
    assert.match(pkg, /disableImplicitLinking: true/);
  });

  // ── The invitations API ────────────────────────────────────────────────
  const src = readFileSync("src/app/api/invitations/route.ts", "utf8");
  // Making and mailing one is lib/auth/invite-wave; the route only calls it.
  const send = readFileSync("src/lib/auth/invite-wave.ts", "utf8");
  await check("invitations API: operator only (isOperatorId on every method)", () => {
    assert.match(src, /if \(!isOperatorId\(userId\)\)/);
    for (const m of ["GET", "POST", "PATCH"])
      assert.match(src, new RegExp(`export async function ${m}[\\s\\S]*?await operatorOnly\\(\\)`));
  });
  await check("invitations API: the link is mailed, never in the answer", () => {
    assert.match(send, /sendEmail\(email/);
    assert.match(send, /return \{ ok: true, invitation \}/);
    assert.match(src, /NextResponse\.json\(made\.invitation, \{ status: 201 \}\)/);
    assert.doesNotMatch(src, /rawToken/);
    const q = readFileSync("src/db/queries/invitations.ts", "utf8");
    assert.doesNotMatch(
      q.match(/const viewColumns = \{[\s\S]*?\};/)![0],
      /token/i,
      "no token in a list",
    );
  });
  await check(
    "invitations API: creation is rate-limited in the database; an address is required",
    () => {
      assert.match(send, /hitActionRateLimit\(\s*inviteCreateRateKey\(operatorId\)/);
      assert.match(src, /email: z\.string\(\)\.trim\(\)\.toLowerCase\(\)\.email\(\)/);
    },
  );

  // ── Lookup sets the cookie ─────────────────────────────────────────────
  await check("lookup and accept are rate-limited and the lookup sets the httpOnly cookie", () => {
    const look = readFileSync("src/app/api/invitations/[token]/route.ts", "utf8");
    const acc = readFileSync("src/app/api/invitations/[token]/accept/route.ts", "utf8");
    for (const s of [look, acc])
      assert.match(s, /hitActionRateLimit\(\s*key,\s*INVITE_ACCEPT_LIMIT/);
    assert.match(
      look,
      /res\.cookies\.set\(INVITE_COOKIE, token, inviteCookieOptions\(found\.expiresAt\)\)/,
    );
  });

  console.log(`\nsignup-invites: ${passed} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
