/**
 * Setting, changing and switching off the PIN ask for the current PIN whenever
 * the account HAS one, wherever it is kept: the account's own column, or the
 * owner account's PIN from the environment while the column is empty.
 *
 * Runs the real handlers (lib/pin-handlers.ts) with a fake account whose own
 * column is empty and whose PIN comes from the environment, looked up through
 * the real rule (lib/private-zone-pin.ts `effectivePinHash`, the one
 * `getEffectivePinHash` applies). PINs, hashes and ids are made up.
 * Run: npx tsx scripts/test/pin-setup-effective-hash.ts
 * (PIN_TEST_LOOKUP=column runs it with the column-only lookup the setup route
 * used before, to show what that let through.)
 */
import assert from "node:assert/strict";
import type { ShellAuditInput } from "@/db/queries/shell-audit-events";
import { createPinAttemptGuard } from "@/lib/pin-attempts";
import { handlePinDisable, handlePinSetup, type PinSaveDeps } from "@/lib/pin-handlers";
import { effectivePinHash } from "@/lib/private-zone-pin";

const USER = "00000000-0000-4000-8000-00000000000a";
const ORIGIN = { ip: "192.0.2.1", userAgent: "fake-agent" };
const ENV_PIN = "000000";
const NEW_PIN = "111111";
const fakeHash = (pin: string) => `fake-hash:${pin}`;
const COLUMN_ONLY = process.env.PIN_TEST_LOOKUP === "column";

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const PIN_OP = "00000000-0000-4000-8000-0000000000aa";
const PIN_OTHER = "00000000-0000-4000-8000-0000000000bb";

/** An account: its own PIN column, whether it is the owner, and the env PIN. */
function world(
  account: {
    column: string | null;
    isDefault: boolean;
    env?: string;
  } /* isDefault: is the operator */,
) {
  const guard = createPinAttemptGuard();
  const audits: ShellAuditInput[] = [];
  const saved: (string | null)[] = [];
  let verifyCalls = 0;
  const deps: PinSaveDeps = {
    getHash: async () =>
      COLUMN_ONLY
        ? account.column
        : effectivePinHash(
            { id: account.isDefault ? PIN_OP : PIN_OTHER, hash: account.column },
            account.env,
            { LOKI_OPERATOR_USER_ID: PIN_OP } as NodeJS.ProcessEnv,
          ),
    verify: async (candidate, hash) => {
      verifyCalls += 1;
      return hash === fakeHash(candidate);
    },
    allow: (userId) => guard(userId, 1_800_000_000_000),
    audit: async (input) => {
      audits.push(input);
    },
    hash: async (candidate) => fakeHash(candidate),
    save: async (_userId, hash) => {
      saved.push(hash);
      account.column = hash;
    },
  };
  return {
    saved,
    audits,
    verifyCalls: () => verifyCalls,
    setup: (body: unknown) => handlePinSetup({ userId: USER, body, origin: ORIGIN, deps }),
    disable: (body: unknown) => handlePinDisable({ userId: USER, body, origin: ORIGIN, deps }),
  };
}

const envOnly = () => world({ column: null, isDefault: true, env: fakeHash(ENV_PIN) });

async function main(): Promise<void> {
  await check("an env-only PIN counts as set: a new PIN needs the current one", async () => {
    const w = envOnly();
    assert.deepEqual(await w.setup({ newPin: NEW_PIN }), {
      status: 400,
      json: { ok: false, error: "Current PIN required" },
    });
    assert.equal((await w.setup({ newPin: NEW_PIN, currentPin: "999999" })).status, 401);
    assert.deepEqual(w.saved, [], "nothing was saved without the current PIN");
    assert.deepEqual(
      w.audits.map((a) => [a.event, a.detail]),
      [["unlock-failed", { at: "pin-setup" }]],
    );
  });

  await check("with the current env PIN, the account gets a PIN of its own", async () => {
    const w = envOnly();
    assert.deepEqual(await w.setup({ newPin: NEW_PIN, currentPin: ENV_PIN }), {
      status: 200,
      json: { ok: true },
      verified: true,
    });
    assert.deepEqual(w.saved, [fakeHash(NEW_PIN)]);
    // From then on its own PIN is the current one, not the env PIN.
    assert.equal((await w.setup({ newPin: "222222", currentPin: ENV_PIN })).status, 401);
    assert.equal((await w.setup({ newPin: "222222", currentPin: NEW_PIN })).status, 200);
  });

  await check("an env-only PIN cannot be switched off without it", async () => {
    const w = envOnly();
    assert.equal((await w.disable({})).status, 400);
    assert.equal((await w.disable({ currentPin: "999999" })).status, 401);
    assert.equal((await w.disable(undefined)).status, 400);
    assert.deepEqual(w.saved, []);
    assert.equal(w.verifyCalls(), 1);
  });

  await check("the env PIN is the owner account's alone", async () => {
    // Another account with no PIN of its own has none: a first PIN needs no
    // current one, and there is nothing to switch off.
    const other = world({ column: null, isDefault: false, env: fakeHash(ENV_PIN) });
    assert.equal((await other.setup({ newPin: NEW_PIN })).status, 200);
    const none = world({ column: null, isDefault: false, env: fakeHash(ENV_PIN) });
    assert.deepEqual(await none.disable({}), {
      status: 200,
      json: { ok: true, alreadyDisabled: true },
    });
    // The owner with no env PIN and no column has none either.
    const bare = world({ column: null, isDefault: true, env: undefined });
    assert.equal((await bare.setup({ newPin: NEW_PIN })).status, 200);
  });

  console.log(`\npin setup effective hash: ${passed} checks passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
