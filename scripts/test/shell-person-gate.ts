/**
 * The shell's gate counts only a person's own session. A session that was
 * opened with a token is not one, on any request method, even when a valid
 * unlock cookie is present.
 *
 * Calls the real helpers in lib/session.ts and the real `loadShellCaller` in
 * lib/shell-access.ts with a fake session lookup, a fake cookie and fake
 * account facts. Ids and the secret are made up.
 * Run: npx tsx scripts/test/shell-person-gate.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
process.env.AUTH_SECRET = "fake-secret-for-the-shell-person-gate-test";

const USER = "00000000-0000-4000-8000-00000000000a";

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

async function main(): Promise<void> {
  const { personUserIdFrom, getPersonSessionUserId } = await import("@/lib/session");
  const { loadShellCaller, decideShellAccess } = await import("@/lib/shell-access");
  type ShellCallerDeps = import("@/lib/shell-access").ShellCallerDeps;
  const { createShellUnlock } = await import("@/lib/shell-unlock-token");

  await check("a token-opened session is not a person; a person's session is", () => {
    assert.equal(personUserIdFrom({ userId: USER, viaToken: true }), null);
    assert.equal(personUserIdFrom({ userId: USER, viaToken: false }), USER);
    assert.equal(personUserIdFrom(null), null);
  });

  await check("getPersonSessionUserId applies that to the session lookup", async () => {
    assert.equal(
      await getPersonSessionUserId(async () => ({ userId: USER, viaToken: true })),
      null,
    );
    assert.equal(
      await getPersonSessionUserId(async () => ({ userId: USER, viaToken: false })),
      USER,
    );
    assert.equal(await getPersonSessionUserId(async () => null), null);
  });

  /** Everything else about the caller is as good as it gets: the operator,
   *  a PIN set, and a fresh, valid unlock cookie. */
  function deps(session: { userId: string; viaToken: boolean } | null) {
    const read = { cookie: 0, operator: 0, pin: 0 };
    const d: ShellCallerDeps = {
      resolveCaller: async () => session,
      unlockCookie: async () => {
        read.cookie += 1;
        return createShellUnlock(USER);
      },
      isOperator: async () => {
        read.operator += 1;
        return true;
      },
      pinConfigured: async () => {
        read.pin += 1;
        return true;
      },
    };
    return { d, read };
  }

  await check("a person with a valid unlock passes the gate", async () => {
    const { d } = deps({ userId: USER, viaToken: false });
    const caller = await loadShellCaller(d);
    assert.ok(caller);
    assert.equal(caller.userId, USER);
    assert.deepEqual(caller.signals, { isOperator: true, pinConfigured: true, unlock: "ok" });
    assert.deepEqual(decideShellAccess(caller.signals, true), { ok: true });
  });

  await check("a token-opened session with the same valid unlock is no caller", async () => {
    const { d, read } = deps({ userId: USER, viaToken: true });
    assert.equal(await loadShellCaller(d), null);
    assert.deepEqual(read, { cookie: 0, operator: 0, pin: 0 }, "nothing further is read");
  });

  await check("no session is no caller", async () => {
    const { d } = deps(null);
    assert.equal(await loadShellCaller(d), null);
  });

  await check("a person without an unlock is known but locked", async () => {
    const { d } = deps({ userId: USER, viaToken: false });
    const caller = await loadShellCaller({ ...d, unlockCookie: async () => undefined });
    assert.ok(caller);
    assert.equal(caller.signals.unlock, "invalid");
    assert.deepEqual(decideShellAccess(caller.signals, true), {
      ok: false,
      status: 403,
      code: "locked",
    });
  });

  await check("a failing account lookup reads as not allowed", async () => {
    const { d } = deps({ userId: USER, viaToken: false });
    const caller = await loadShellCaller({
      ...d,
      isOperator: async () => {
        throw new Error("lookup failed");
      },
    });
    assert.ok(caller);
    assert.equal(caller.signals.isOperator, false);
  });

  console.log(`\nshell person gate: ${passed} checks passed`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
