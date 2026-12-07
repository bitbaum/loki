/**
 * The sign-up gate on every Loki-side path that can make an account
 * (src/lib/auth/signup-gate.ts). AccountKit's own write is pinned in
 * signup-gate-accountkit.ts; this file covers the rest:
 *
 * - the flag: only the exact string "true" opens it;
 * - POST /api/auth/register and POST /api/invitations/:token/accept: refused
 *   with the one generic answer before any database read, and reached when
 *   open (the project invitation accept: project-invite-accept-gate.ts);
 * - X (findOrCreateTwitterUser), OrangeCat's first sign-in (orangecatUserStore
 *   .insert), AccountKit's Loki row (ensureLokiUser): a new person is refused,
 *   an existing one still resolves;
 * - Auth.js: the adapter's createUser refuses, the signIn callback sends a
 *   first-time OAuth visitor to the waitlist and lets existing people and
 *   signed-in linkers through;
 * - the AccountKit sign-in hook's backstop: a session for a person with no
 *   Loki row ends, a fresh orphan is removed, an existing person signs in.
 *
 * Run: npx tsx scripts/test/signup-gate-paths.ts
 */
import assert from "node:assert/strict";
import { fakeDbState, installFakeDb, type FakeDbState } from "./lib/fake-db";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.DATABASE_POOL_URL;
delete process.env.RESEND_API_KEY;

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const CLOSED: [string, string | undefined][] = [
  ["unset", undefined],
  ["'false'", "false"],
  ["'1'", "1"],
  ["'TRUE'", "TRUE"],
  ["' true'", " true"],
];

function setFlag(value: string | undefined) {
  if (value === undefined) delete process.env.LOKI_SIGNUPS_OPEN;
  else process.env.LOKI_SIGNUPS_OPEN = value;
}

const UUID = "11111111-1111-4111-8111-111111111111";

console.log("signup-gate-paths:");

async function main() {
  const gate = await import("@/lib/auth/signup-gate");
  const { db } = await import("@/db");
  let state: FakeDbState = fakeDbState();
  const fresh = (over: Partial<FakeDbState> = {}) => {
    state = fakeDbState(over);
    installFakeDb(db, state);
    return state;
  };
  fresh();

  await check("the flag opens only for exactly 'true'", () => {
    assert.equal(gate.signupsOpen({}), false);
    for (const v of ["", "false", "1", "TRUE", "True", "yes", " true", "true "]) {
      assert.equal(gate.signupsOpen({ LOKI_SIGNUPS_OPEN: v }), false, JSON.stringify(v));
    }
    assert.equal(gate.signupsOpen({ LOKI_SIGNUPS_OPEN: "true" }), true);
    assert.throws(() => gate.assertSignupsOpen({}), gate.SignupsPausedError);
    assert.doesNotThrow(() => gate.assertSignupsOpen({ LOKI_SIGNUPS_OPEN: "true" }));
  });

  await check(
    "the refusal is one generic sentence, a 403 and a pointer to the waitlist",
    async () => {
      const res = gate.signupsPausedResponse();
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.error, gate.SIGNUPS_PAUSED_MESSAGE);
      assert.equal(body.waitlist, gate.WAITLIST_PATH);
      assert.doesNotMatch(gate.SIGNUPS_PAUSED_MESSAGE, /exist|taken|already|registered/i);
    },
  );

  // ── POST /api/auth/register ────────────────────────────────────────────
  const register = await import("@/app/api/auth/register/route");
  const registerBody = (email: string) =>
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
      body: JSON.stringify({ name: "New Person", email, password: "Sup3r-secret-pass!" }),
    });
  for (const [label, value] of CLOSED) {
    await check(
      `register, ${label}: refused before the database, for a new and a taken address`,
      async () => {
        setFlag(value);
        fresh({ findFirst: { users: { id: UUID, email: "taken@example.com" } } });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const a = await register.POST(registerBody("new@example.com") as any);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const b = await register.POST(registerBody("taken@example.com") as any);
        assert.equal(a.status, 403);
        assert.equal(b.status, 403);
        assert.deepEqual(await a.json(), await b.json());
        assert.deepEqual(state.calls, [], "no database call at all");
      },
    );
  }
  await check("register, exactly 'true': a new account is created", async () => {
    setFlag("true");
    fresh({ insertRows: [{ id: UUID }] });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await register.POST(registerBody("open@example.com") as any);
    assert.equal(res.status, 201);
    assert.ok(state.calls.some((c) => c.op === "insert" && c.table === "users"));
    // The welcome mails are fire-and-forget; let them land before the next check.
    await new Promise((resolve) => setTimeout(resolve, 200));
  });

  await check("createUser itself refuses while closed (any future caller)", async () => {
    setFlag(undefined);
    fresh();
    const { createUser } = await import("@/db/queries/users");
    await assert.rejects(
      () => createUser({ name: "x", email: "x@example.com", passwordHash: "h" }),
      gate.SignupsPausedError,
    );
    assert.deepEqual(state.calls, []);
  });

  // ── POST /api/invitations/:token/accept ───────────────────────────────
  const acceptRoute = await import("@/app/api/invitations/[token]/accept/route");
  const acceptReq = () =>
    new Request("http://localhost/api/invitations/abc/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Invited", password: "Sup3r-secret-pass!" }),
    });
  const params = { params: Promise.resolve({ token: "abc" }) };
  // Closed sign-ups are invite-only (inviteAdmits): an unknown token or an
  // open link gets the one generic refusal and makes no account; only an
  // invitation made for a named address gets through.
  const openLink = { email: null, usedAt: null, createdBy: UUID, token: "abc" };
  const addressed = { email: "agata@example.com", usedAt: null, createdBy: UUID, token: "abc" };
  const madeNoAccount = () =>
    assert.ok(!state.calls.some((c) => c.op === "insert"), "an account was made");
  for (const [label, value] of CLOSED) {
    await check(`invitation accept, ${label}: unknown token refused, no account`, async () => {
      setFlag(value);
      fresh();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await acceptRoute.POST(acceptReq() as any, params);
      assert.equal(res.status, 403);
      assert.equal((await res.json()).code, gate.SIGNUPS_PAUSED_CODE);
      madeNoAccount();
    });
  }
  await check("invitation accept, closed: an open link is refused, no account", async () => {
    setFlag(undefined);
    fresh({ selectRows: [openLink] });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await acceptRoute.POST(acceptReq() as any, params);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, gate.SIGNUPS_PAUSED_CODE);
    madeNoAccount();
  });
  await check("invitation accept, closed: an addressed invitation makes the account", async () => {
    setFlag(undefined);
    fresh({
      selectRows: (n) => (n === 0 ? [addressed] : []),
      updateRows: [{ id: "inv-1" }],
      insertRows: [{ id: UUID }],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await acceptRoute.POST(acceptReq() as any, params);
    assert.equal(res.status, 200);
    const first = state.calls.findIndex((c) => c.op === "update" && c.table === "invitations");
    const made = state.calls.findIndex((c) => c.op === "insert" && c.table === "users");
    assert.ok(first >= 0 && made > first, "the invitation is claimed before the account is made");
  });
  await check("invitation accept, closed: the wrong address is refused, no account", async () => {
    setFlag(undefined);
    fresh({ selectRows: [addressed] });
    const wrong = new Request("http://localhost/api/invitations/abc/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Someone",
        password: "Sup3r-secret-pass!",
        email: "someone-else@example.com",
      }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await acceptRoute.POST(wrong as any, params);
    assert.equal(res.status, 403);
    madeNoAccount();
  });
  await check(
    "invitation accept, closed: a second accept of one invitation makes nothing",
    async () => {
      setFlag(undefined);
      fresh({ selectRows: [addressed], updateRows: [], insertRows: [{ id: UUID }] });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await acceptRoute.POST(acceptReq() as any, params);
      assert.equal(res.status, 409);
      madeNoAccount();
    },
  );
  await check("invitation accept, exactly 'true': reaches the invitation", async () => {
    setFlag("true");
    fresh();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await acceptRoute.POST(acceptReq() as any, params);
    assert.equal(res.status, 400, "unknown token, so the gate let it through");
    assert.ok(state.calls.length > 0);
  });
  await check("acceptInvitation itself refuses an unknown token while closed", async () => {
    setFlag("false");
    fresh();
    const { acceptInvitation } = await import("@/db/queries/invitations");
    await assert.rejects(() => acceptInvitation("abc", "n", "h"), gate.SignupsPausedError);
    madeNoAccount();
  });
  await check("inviteAdmits: the rule, closed and open", async () => {
    const { inviteAdmits } = await import("@/db/queries/invitations");
    const at = new Date();
    const mail = "agata@example.com";
    assert.deepEqual(inviteAdmits(null, undefined, false), { ok: false, reason: "paused" });
    assert.deepEqual(inviteAdmits({ email: null, usedAt: null }, undefined, false), {
      ok: false,
      reason: "paused",
    });
    assert.deepEqual(inviteAdmits({ email: mail, usedAt: null }, undefined, false), { ok: true });
    assert.deepEqual(inviteAdmits({ email: mail, usedAt: null }, "AGATA@example.com ", false), {
      ok: true,
    });
    assert.deepEqual(inviteAdmits({ email: mail, usedAt: at }, undefined, false), {
      ok: false,
      reason: "paused",
    });
    assert.deepEqual(inviteAdmits({ email: null, usedAt: null }, undefined, true), { ok: true });
    assert.deepEqual(inviteAdmits({ email: mail, usedAt: at }, undefined, true), {
      ok: false,
      reason: "used",
    });
    assert.deepEqual(inviteAdmits({ email: mail, usedAt: null }, "x@example.com", true), {
      ok: false,
      reason: "address",
    });
  });

  // POST /api/invitations/project/:token: see project-invite-accept-gate.ts
  // (it makes no account, so only a signed-out caller meets the gate).

  // ── X ──────────────────────────────────────────────────────────────────
  const { findOrCreateTwitterUser } = await import("@/db/queries/oauth-x");
  for (const [label, value] of CLOSED) {
    await check(`X, ${label}: a new X user is refused, nothing written`, async () => {
      setFlag(value);
      fresh({ selectRows: [] });
      await assert.rejects(() => findOrCreateTwitterUser("42", "newbie"), gate.SignupsPausedError);
      assert.ok(!state.calls.some((c) => c.op === "insert"));
    });
    await check(`X, ${label}: an existing X user still signs in`, async () => {
      setFlag(value);
      const existing = { id: UUID, name: "Old", email: null, username: "old" };
      fresh({ selectRows: [{ userId: UUID }], findFirst: { users: existing } });
      assert.deepEqual(await findOrCreateTwitterUser("42", "old"), existing);
      assert.ok(!state.calls.some((c) => c.op === "insert"));
    });
  }
  await check("X, exactly 'true': a new X user is created", async () => {
    setFlag("true");
    fresh({ selectRows: [], insertRows: [{ id: UUID, name: "newbie" }] });
    const user = await findOrCreateTwitterUser("42", "newbie");
    assert.equal(user.id, UUID);
    assert.ok(state.calls.some((c) => c.op === "insert" && c.table === "users"));
  });

  // ── OrangeCat (Auth.js runtime's first sign-in) ───────────────────────
  const { orangecatUserStore } = await import("@/lib/auth/orangecat-store");
  for (const [label, value] of CLOSED) {
    await check(
      `OrangeCat, ${label}: a first sign-in creates nobody; a linked person still resolves`,
      async () => {
        setFlag(value);
        fresh({ findFirst: { users: { id: UUID, orangecatActorId: UUID, passwordHash: "x" } } });
        const found = await orangecatUserStore.findBySub(UUID);
        assert.equal(found?.id, UUID);
        assert.equal((found as Record<string, unknown>).passwordHash, undefined);
        await assert.rejects(
          () =>
            orangecatUserStore.insert({
              orangecatSub: UUID,
              email: "new@orangecat.ch",
              name: "N",
              image: null,
            }),
          gate.SignupsPausedError,
        );
        assert.ok(!state.calls.some((c) => c.op === "insert"));
      },
    );
  }
  await check("OrangeCat, exactly 'true': a first sign-in creates the user", async () => {
    setFlag("true");
    fresh({ insertRows: [{ id: UUID, email: "new@orangecat.ch" }] });
    const created = await orangecatUserStore.insert({
      orangecatSub: UUID,
      email: "new@orangecat.ch",
      name: "N",
      image: null,
    });
    assert.equal(created.id, UUID);
  });

  // ── AccountKit: Loki's row (backstop behind the plugin) ───────────────
  const { ensureLokiUser } = await import("@/lib/auth/shared/accounts");
  const created = {
    userId: UUID,
    providerId: "github",
    accountId: "gh-1",
    tokens: {
      accessToken: "tok",
      refreshToken: null,
      idToken: null,
      accessTokenExpiresAt: null,
      scope: null,
    },
  };
  for (const [label, value] of CLOSED) {
    await check(
      `AccountKit row, ${label}: no Loki row and no tokens for a new person`,
      async () => {
        setFlag(value);
        fresh({ selectRows: [] });
        await ensureLokiUser(created);
        assert.ok(!state.calls.some((c) => c.op === "insert"));
      },
    );
    await check(
      `AccountKit row, ${label}: an existing person keeps their row and tokens`,
      async () => {
        setFlag(value);
        fresh({ selectRows: [{ id: UUID }] });
        await ensureLokiUser(created);
        assert.ok(!state.calls.some((c) => c.op === "insert" && c.table === "users"));
        assert.ok(state.calls.some((c) => c.op === "insert" && c.table === "accounts"));
      },
    );
  }
  await check("AccountKit row, exactly 'true': a new person gets their Loki row", async () => {
    setFlag("true");
    fresh({
      selectRows: (n) => (n === 0 ? [] : [{ email: "n@example.com", name: "N", verified: true }]),
    });
    await ensureLokiUser(created);
    assert.ok(state.calls.some((c) => c.op === "insert" && c.table === "users"));
  });

  // ── Auth.js ────────────────────────────────────────────────────────────
  const authjs = await import("@/lib/auth/authjs-signup-gate");
  await check("Auth.js adapter: createUser refuses while closed, passes when 'true'", async () => {
    let made = 0;
    const adapter = { createUser: async (u: { id: string }) => (made++, u) };
    for (const [, value] of CLOSED) {
      const env = value === undefined ? {} : { LOKI_SIGNUPS_OPEN: value };
      const gated = authjs.gateAdapterCreateUser(adapter as never, env);
      await assert.rejects(
        () => gated.createUser!({ id: "x", email: "e@x.ch", emailVerified: null }),
        gate.SignupsPausedError,
      );
    }
    assert.equal(made, 0);
    const open = authjs.gateAdapterCreateUser(adapter as never, { LOKI_SIGNUPS_OPEN: "true" });
    await open.createUser!({ id: "x", email: "e@x.ch", emailVerified: null });
    assert.equal(made, 1);
  });

  await check(
    "Auth.js signIn: first-time OAuth goes to the waitlist; existing people pass",
    async () => {
      const known = new Set([UUID]);
      const emails = new Set(["old@example.com"]);
      const deps = {
        userExists: async (id: string) => known.has(id),
        userExistsByEmail: async (e: string) => emails.has(e),
      };
      const github = { type: "oauth", provider: "github" };
      for (const [, value] of CLOSED) {
        const env = value === undefined ? {} : { LOKI_SIGNUPS_OPEN: value };
        const run = (
          user: { id?: string; email?: string | null },
          account = github,
          cookie = false,
        ) => authjs.authJsSignInRedirect({ user, account, hasSessionCookie: cookie }, deps, env);
        // New GitHub person, no session: waitlist.
        assert.equal(
          await run({ id: "41178744", email: "new@example.com" }),
          "/waitlist?from=sign-in",
        );
        // Linked already (Auth.js hands the stored uuid): pass.
        assert.equal(await run({ id: UUID, email: "x@example.com" }), null);
        // Same verified address as an account (GitHub links by email): pass.
        assert.equal(await run({ id: "41178744", email: "old@example.com" }), null);
        // OrangeCat never links by email.
        assert.equal(
          await run(
            { id: "sub", email: "old@example.com" },
            { type: "oidc", provider: "orangecat" },
          ),
          "/waitlist?from=sign-in",
        );
        // A signed-in person linking another provider: the adapter decides.
        assert.equal(await run({ id: "41178744", email: "new@example.com" }, github, true), null);
        // Password sign-ins resolve existing users only.
        assert.equal(
          await run({ id: "x" }, { type: "credentials", provider: "email-password" }),
          null,
        );
      }
      assert.equal(
        await authjs.authJsSignInRedirect(
          { user: { id: "1", email: "new@example.com" }, account: github, hasSessionCookie: false },
          deps,
          { LOKI_SIGNUPS_OPEN: "true" },
        ),
        null,
      );
    },
  );

  await check("Auth.js session cookie is recognised in both spellings", () => {
    assert.equal(authjs.hasAuthJsSessionCookie(["authjs.session-token"]), true);
    assert.equal(authjs.hasAuthJsSessionCookie(["__Secure-authjs.session-token.0"]), true);
    assert.equal(authjs.hasAuthJsSessionCookie(["authjs.csrf-token", "theme"]), false);
  });

  // ── AccountKit sign-in hook backstop, in a real better-auth ───────────
  const { betterAuth } = await import("better-auth");
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  const { lokiSignInHook } = await import("@/lib/auth/shared/sign-in-hook");
  const BASE = "http://localhost:3000";
  const PASSWORD = "correct horse battery staple";
  const instance = () => {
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
      plugins: [lokiSignInHook()],
    });
    return { auth, store };
  };
  const call = (auth: ReturnType<typeof instance>["auth"], path: string, body: unknown) =>
    auth.handler(
      new Request(`${BASE}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify(body),
      }),
    );
  // A person who slipped past the gate (made while "open" with no Loki row).
  const slipped = async () => {
    const { auth, store } = instance();
    setFlag("true");
    fresh({ selectRows: [] });
    const res = await call(auth, "/sign-up/email", {
      email: "slip@example.com",
      password: PASSWORD,
      name: "Slip",
    });
    assert.equal(res.status, 200);
    return { auth, store };
  };

  await check(
    "backstop: closed, no Loki row: session ended, fresh orphan removed, generic 403",
    async () => {
      const { auth, store } = await slipped();
      setFlag(undefined);
      fresh({ selectRows: [] });
      const res = await call(auth, "/sign-in/email", {
        email: "slip@example.com",
        password: PASSWORD,
      });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).code, gate.SIGNUPS_PAUSED_CODE);
      assert.equal(store.session.length, 0, "session revoked");
      assert.equal(store.user.length, 0, "orphan removed");
    },
  );

  await check(
    "backstop: an old AccountKit person without a Loki row loses the session, keeps the record",
    async () => {
      const { auth, store } = await slipped();
      store.user[0].createdAt = new Date(Date.now() - 24 * 3600 * 1000);
      setFlag("false");
      fresh({ selectRows: [] });
      const res = await call(auth, "/sign-in/email", {
        email: "slip@example.com",
        password: PASSWORD,
      });
      assert.equal(res.status, 403);
      assert.equal(store.session.length, 0);
      assert.equal(store.user.length, 1);
    },
  );

  await check("backstop: closed, an existing person (Loki row) signs in normally", async () => {
    const { auth, store } = await slipped();
    setFlag(undefined);
    fresh({ selectRows: [{ id: UUID }] });
    const res = await call(auth, "/sign-in/email", {
      email: "slip@example.com",
      password: PASSWORD,
    });
    assert.equal(res.status, 200);
    assert.equal(store.session.length, 1);
  });

  setFlag(undefined);
  console.log(`\n${passed} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
