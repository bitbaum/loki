/**
 * The sign-up gate on the runtime production runs (AUTH_RUNTIME=accountkit):
 * Loki's better-auth plugin (src/lib/auth/shared/signup-gate-plugin.ts) in a
 * real better-auth instance over the in-memory adapter.
 *
 * Pins, for each value the flag can hold:
 * - unset, "false", "1", "TRUE": a password sign-up is refused with the one
 *   generic sentence, for a new address AND for a taken one (no enumeration);
 *   a sign-in link to a new address lands on an error, and nobody is created;
 *   the user-create write itself refuses (the choke point every OAuth/OIDC
 *   first sign-in goes through);
 * - an existing person still signs in, by password and by sign-in link;
 * - exactly "true": a new person can sign up.
 * Plus the backstop's orphan window (src/lib/auth/shared/sign-in-hook.ts).
 *
 * Run: npx tsx scripts/test/signup-gate-accountkit.ts
 */
import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { magicLink } from "better-auth/plugins";
import { lokiSignupGate } from "@/lib/auth/shared/signup-gate-plugin";
import { SIGNUPS_PAUSED_CODE, SIGNUPS_PAUSED_MESSAGE } from "@/lib/auth/signup-gate";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const BASE = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";

function makeAuth(env: NodeJS.ProcessEnv) {
  const store: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const links: string[] = [];
  const auth = betterAuth({
    baseURL: BASE,
    secret: "test-secret-test-secret-test-secret-0123",
    database: memoryAdapter(store),
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: true, autoSignIn: true },
    plugins: [
      magicLink({
        sendMagicLink: async ({ url }) => {
          links.push(url);
        },
      }),
      lokiSignupGate(env),
    ],
  });
  return { auth, store, links };
}

const post = (auth: ReturnType<typeof makeAuth>["auth"], path: string, body: unknown) =>
  auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify(body),
    }),
  );

async function seedExisting(env: NodeJS.ProcessEnv) {
  // The person existed before the gate closed: created while it was open.
  const open = makeAuth({ LOKI_SIGNUPS_OPEN: "true" });
  const res = await post(open.auth, "/sign-up/email", {
    email: "existing@example.com",
    password: PASSWORD,
    name: "Existing",
  });
  assert.equal(res.status, 200, "seed sign-up while open");
  // Same store, gate as the env under test.
  const store = open.store;
  const links: string[] = [];
  const auth = betterAuth({
    baseURL: BASE,
    secret: "test-secret-test-secret-test-secret-0123",
    database: memoryAdapter(store),
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: true, autoSignIn: true },
    plugins: [
      magicLink({
        sendMagicLink: async ({ url }) => {
          links.push(url);
        },
      }),
      lokiSignupGate(env),
    ],
  });
  return { auth, store, links };
}

console.log("signup-gate-accountkit:");

async function main() {
  for (const [label, env] of [
    ["unset", {}],
    ["'false'", { LOKI_SIGNUPS_OPEN: "false" }],
    ["'1'", { LOKI_SIGNUPS_OPEN: "1" }],
    ["'TRUE'", { LOKI_SIGNUPS_OPEN: "TRUE" }],
  ] as const) {
    await check(
      `${label}: password sign-up refused, same answer for a new and a taken address`,
      async () => {
        const { auth, store } = await seedExisting(env);
        const before = store.user.length;
        const fresh = await post(auth, "/sign-up/email", {
          email: "new@example.com",
          password: PASSWORD,
          name: "New",
        });
        const taken = await post(auth, "/sign-up/email", {
          email: "existing@example.com",
          password: PASSWORD,
          name: "Again",
        });
        assert.equal(fresh.status, 403);
        assert.equal(taken.status, 403);
        const a = await fresh.json();
        const b = await taken.json();
        assert.deepEqual(a, b, "a taken address must read exactly like a free one");
        assert.equal(a.message, SIGNUPS_PAUSED_MESSAGE);
        assert.equal(a.code, SIGNUPS_PAUSED_CODE);
        assert.equal(store.user.length, before, "nobody created");
      },
    );

    await check(`${label}: a sign-in link to a new address creates nobody`, async () => {
      const { auth, store, links } = await seedExisting(env);
      const before = store.user.length;
      const sessionsBefore = store.session.length;
      const sent = await post(auth, "/sign-in/magic-link", {
        email: "stranger@example.com",
        callbackURL: "/",
        errorCallbackURL: "/sign-in/error",
      });
      assert.equal(sent.status, 200, "the send answers the same for any address");
      const res = await auth.handler(new Request(links.at(-1)!, { headers: { origin: BASE } }));
      assert.equal(res.status, 302);
      const location = res.headers.get("location") ?? "";
      assert.match(location, /SIGNUPS_PAUSED|waitlist/, location);
      assert.equal(store.user.length, before, "nobody created");
      assert.equal(store.session.length, sessionsBefore, "no new session for anyone");
    });

    await check(
      `${label}: the user-create write itself refuses (every OAuth/OIDC first sign-in)`,
      async () => {
        const { auth, store } = makeAuth(env);
        const ctx = await auth.$context;
        await assert.rejects(
          () =>
            ctx.internalAdapter.createUser({
              email: "oauth-new@example.com",
              name: "OAuth",
              emailVerified: true,
            }),
          (error: { body?: { code?: string } }) => error.body?.code === SIGNUPS_PAUSED_CODE,
        );
        assert.equal(store.user.length, 0);
      },
    );

    await check(
      `${label}: an existing person still signs in, by password and by link`,
      async () => {
        const { auth, links } = await seedExisting(env);
        const res = await post(auth, "/sign-in/email", {
          email: "existing@example.com",
          password: PASSWORD,
        });
        assert.equal(res.status, 200);
        assert.match(res.headers.get("set-cookie") ?? "", /session_token=/);

        await post(auth, "/sign-in/magic-link", {
          email: "existing@example.com",
          callbackURL: "/",
        });
        const verified = await auth.handler(
          new Request(links.at(-1)!, { headers: { origin: BASE } }),
        );
        assert.equal(verified.status, 302);
        assert.doesNotMatch(verified.headers.get("location") ?? "", /error|waitlist/);
        assert.match(verified.headers.get("set-cookie") ?? "", /session_token=/);
      },
    );
  }

  await check("exactly 'true': a new person can sign up", async () => {
    const { auth, store } = makeAuth({ LOKI_SIGNUPS_OPEN: "true" });
    const res = await post(auth, "/sign-up/email", {
      email: "new@example.com",
      password: PASSWORD,
      name: "New",
    });
    assert.equal(res.status, 200);
    assert.equal(store.user.length, 1);
  });

  await check("a request cannot open the gate (query, body or header)", async () => {
    const { auth, store } = makeAuth({});
    const res = await auth.handler(
      new Request(`${BASE}/api/auth/sign-up/email?LOKI_SIGNUPS_OPEN=true`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: BASE,
          "x-loki-signups-open": "true",
        },
        body: JSON.stringify({
          email: "sneaky@example.com",
          password: PASSWORD,
          name: "Sneaky",
          LOKI_SIGNUPS_OPEN: "true",
        }),
      }),
    );
    assert.equal(res.status, 403);
    assert.equal(store.user.length, 0);
  });

  await check(
    "a browser round trip (GET, like an OAuth callback) that hits the gate lands on the waitlist",
    async () => {
      const { createAuthEndpoint } = await import("better-auth/api");
      // Stands in for /callback/:id: a GET whose handler creates the person.
      const fakeCallback = {
        id: "fake-callback",
        endpoints: {
          fakeCallback: createAuthEndpoint("/fake/callback", { method: "GET" }, async (ctx) => {
            await ctx.context.internalAdapter.createUser({
              email: "oauth-new@example.com",
              name: "OAuth",
              emailVerified: true,
            });
            return ctx.json({ ok: true });
          }),
        },
      };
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
        plugins: [fakeCallback, lokiSignupGate({})],
      });
      const res = await auth.handler(new Request(`${BASE}/api/auth/fake/callback`));
      assert.equal(res.status, 302);
      assert.equal(res.headers.get("location"), `${BASE}/waitlist?from=sign-in`);
      assert.equal(store.user.length, 0);
    },
  );

  const { isFreshOrphan, ORPHAN_WINDOW_MS } = await import("@/lib/auth/shared/signup-gate-plugin");
  await check("backstop: only a person made moments ago counts as this request's orphan", () => {
    const now = Date.parse("2026-12-06T12:00:00Z");
    assert.equal(isFreshOrphan(new Date(now - 1000), now), true);
    assert.equal(isFreshOrphan(new Date(now - ORPHAN_WINDOW_MS - 1), now), false);
    assert.equal(isFreshOrphan(undefined, now), false);
    assert.equal(isFreshOrphan("not a date", now), false);
  });

  console.log(`\n${passed} passed`);
}

// The proven-inbox lookup (Skif DLE-24 S3a) opens the database pool when a
// DATABASE_URL is set: exit explicitly, as the other database-touching tests do.
main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
