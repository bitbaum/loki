/**
 * PIN attempts: one count per account across every place a PIN is checked,
 * and the rule for a new PIN's length.
 *
 * Runs the real guard (lib/pin-attempts.ts) on a fake clock and the four
 * handlers (lib/pin-handlers.ts) with a fake hash lookup, a fake comparison
 * and a fake audit writer. Every PIN and id here is made up.
 * Run: npx tsx scripts/test/pin-attempts.ts
 */
import assert from "node:assert/strict";
import type { ShellAuditInput } from "@/db/queries/shell-audit-events";
import { PIN_MAX_DIGITS, PIN_MIN_LENGTH } from "@/lib/constants/auth";
import { PIN_ATTEMPT_WINDOWS, allowPinAttempt, createPinAttemptGuard } from "@/lib/pin-attempts";
import {
  handlePinDisable,
  handlePinSetup,
  handlePinVerify,
  handleShellUnlock,
  validateNewPin,
  type PinSaveDeps,
} from "@/lib/pin-handlers";

const USER = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const T0 = 1_800_000_000_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ORIGIN = { ip: "192.0.2.1", userAgent: "fake-agent" };

const RIGHT = "000000";
const WRONG = "999999";
const fakeHash = (pin: string) => `fake-hash:${pin}`;

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

/** A world with one account whose PIN is `pin` (null = none set). */
function world(pin: string | null = RIGHT) {
  const clock = { now: T0 };
  const guard = createPinAttemptGuard();
  const state = { hash: pin === null ? null : fakeHash(pin) };
  const audits: ShellAuditInput[] = [];
  const saved: (string | null)[] = [];
  let verifyCalls = 0;
  const deps: PinSaveDeps = {
    getHash: async () => state.hash,
    verify: async (candidate, hash) => {
      verifyCalls += 1;
      return hash === fakeHash(candidate);
    },
    allow: (userId) => guard(userId, clock.now),
    audit: async (input) => {
      audits.push(input);
    },
    hash: async (candidate) => fakeHash(candidate),
    save: async (_userId, hash) => {
      saved.push(hash);
      state.hash = hash;
    },
  };
  return {
    clock,
    deps,
    audits,
    saved,
    verifyCalls: () => verifyCalls,
    setup: (body: unknown) => handlePinSetup({ userId: USER, body, origin: ORIGIN, deps }),
    disable: (body: unknown) => handlePinDisable({ userId: USER, body, origin: ORIGIN, deps }),
    verify: (body: unknown) => handlePinVerify({ userId: USER, body, origin: ORIGIN, deps }),
    unlock: (pin: string) => handleShellUnlock({ userId: USER, pin, origin: ORIGIN, deps }),
  };
}

async function main(): Promise<void> {
  // ── The guard, on a fake clock ─────────────────────────────────────────────
  await check("the windows are 5 a minute, 30 an hour, 100 a day", () => {
    assert.deepEqual(PIN_ATTEMPT_WINDOWS, {
      minute: { limit: 5, windowMs: MINUTE },
      hour: { limit: 30, windowMs: HOUR },
      day: { limit: 100, windowMs: DAY },
    });
  });

  await check("five tries inside a minute pass, the sixth does not, a minute later it does", () => {
    const allow = createPinAttemptGuard();
    for (let i = 0; i < 5; i++) assert.equal(allow(USER, T0 + i * SECOND), true, `try ${i + 1}`);
    assert.equal(allow(USER, T0 + 5 * SECOND), false);
    assert.equal(allow(USER, T0 + 59 * SECOND), false);
    // Another account has its own count.
    assert.equal(allow(OTHER, T0 + 5 * SECOND), true);
    // The first try ages out one minute after it was made.
    assert.equal(allow(USER, T0 + MINUTE), true);
  });

  await check("a refused try is not counted", () => {
    const allow = createPinAttemptGuard();
    for (let i = 0; i < 5; i++) allow(USER, T0);
    for (let i = 0; i < 50; i++) assert.equal(allow(USER, T0 + SECOND), false);
    for (let i = 0; i < 5; i++) assert.equal(allow(USER, T0 + MINUTE + SECOND), true);
    assert.equal(allow(USER, T0 + MINUTE + SECOND), false);
  });

  await check("the hour window blocks after 30, however they are spread", () => {
    const allow = createPinAttemptGuard();
    // Five a minute for six minutes: 30 tries, never over the minute limit.
    for (let m = 0; m < 6; m++) {
      for (let i = 0; i < 5; i++) assert.equal(allow(USER, T0 + m * MINUTE + i), true);
    }
    assert.equal(allow(USER, T0 + 10 * MINUTE), false, "the 31st inside the hour");
    assert.equal(allow(USER, T0 + 59 * MINUTE), false);
    assert.equal(allow(USER, T0 + HOUR), true, "the first try has aged out of the hour");
  });

  await check("the day window blocks after 100", () => {
    const allow = createPinAttemptGuard();
    let made = 0;
    // 30 an hour (five a minute for six minutes), every two hours, until 100.
    for (let h = 0; made < 100; h += 2) {
      for (let m = 0; m < 6 && made < 100; m++) {
        for (let i = 0; i < 5 && made < 100; i++) {
          assert.equal(allow(USER, T0 + h * HOUR + m * MINUTE + i), true, `try ${made + 1}`);
          made += 1;
        }
      }
    }
    assert.equal(made, 100);
    assert.equal(allow(USER, T0 + 12 * HOUR), false, "the 101st inside the day");
    assert.equal(allow(USER, T0 + 23 * HOUR), false);
    assert.equal(allow(USER, T0 + DAY), true, "the first try has aged out of the day");
  });

  await check("the app's own guard is one of these", () => {
    const id = `fake-user-${T0}`;
    for (let i = 0; i < 5; i++) assert.equal(allowPinAttempt(id, T0), true);
    assert.equal(allowPinAttempt(id, T0), false);
  });

  // ── The handlers ───────────────────────────────────────────────────────────
  await check("the sixth check inside a minute is a 429 and nothing is compared", async () => {
    const w = world();
    for (let i = 0; i < 5; i++) {
      const res = await w.setup({ newPin: "111111", currentPin: WRONG });
      assert.equal(res.status, 401);
    }
    assert.equal(w.verifyCalls(), 5);
    const sixth = await w.setup({ newPin: "111111", currentPin: RIGHT });
    assert.equal(sixth.status, 429);
    assert.equal(sixth.json.ok, false);
    assert.equal(w.verifyCalls(), 5, "the comparison was not run");
    assert.deepEqual(w.saved, [], "and the PIN was not changed");
    assert.deepEqual(w.audits.at(-1), {
      userId: USER,
      event: "denied",
      ...ORIGIN,
      detail: { code: "rate-limited", at: "pin-setup" },
    });
  });

  await check("all four places draw on the same count", async () => {
    const w = world();
    assert.equal((await w.setup({ newPin: "111111", currentPin: WRONG })).status, 401);
    assert.equal((await w.disable({ currentPin: WRONG })).status, 401);
    assert.equal((await w.unlock(WRONG)).status, 401);
    assert.equal((await w.verify({ pin: WRONG })).status, 401);
    assert.equal((await w.verify({ pin: WRONG })).status, 401);
    assert.equal(w.verifyCalls(), 5);
    // Five used, one each or two: every door is now shut, even with the right PIN.
    const shut = [
      ["pin-setup", await w.setup({ newPin: "111111", currentPin: RIGHT })],
      ["pin-disable", await w.disable({ currentPin: RIGHT })],
      ["unlock", await w.unlock(RIGHT)],
      ["pin", await w.verify({ pin: RIGHT })],
    ] as const;
    for (const [at, res] of shut) {
      assert.equal(res.status, 429, at);
      assert.equal(res.verified, undefined, at);
    }
    assert.equal(w.verifyCalls(), 5, "nothing was compared past the limit");
    assert.deepEqual(w.saved, []);
    assert.deepEqual(
      w.audits.slice(-4).map((a) => [a.event, a.detail]),
      shut.map(([at]) => ["denied", { code: "rate-limited", at }]),
    );
    // A minute later the right PIN works again.
    w.clock.now = T0 + MINUTE;
    assert.equal((await w.verify({ pin: RIGHT })).verified, true);
  });

  await check("each failed check writes one audit row that names the place", async () => {
    const w = world();
    await w.setup({ newPin: "111111", currentPin: WRONG });
    await w.disable({ currentPin: WRONG });
    await w.unlock(WRONG);
    await w.verify({ pin: WRONG });
    assert.deepEqual(
      w.audits,
      ["pin-setup", "pin-disable", "unlock", "pin"].map((at) => ({
        userId: USER,
        event: "unlock-failed",
        ...ORIGIN,
        detail: { at },
      })),
    );
    assert.deepEqual(w.saved, []);
  });

  await check("a correct current PIN still changes and switches off the PIN", async () => {
    const w = world();
    const changed = await w.setup({ newPin: "111111", currentPin: RIGHT });
    assert.deepEqual(changed, { status: 200, json: { ok: true }, verified: true });
    assert.deepEqual(w.saved, [fakeHash("111111")]);
    const off = await w.disable({ currentPin: "111111" });
    assert.deepEqual(off, { status: 200, json: { ok: true } });
    assert.deepEqual(w.saved, [fakeHash("111111"), null]);
    assert.deepEqual(w.audits, [], "a correct check writes no failure row");
    assert.deepEqual(await w.disable({ currentPin: "111111" }), {
      status: 200,
      json: { ok: true, alreadyDisabled: true },
    });
  });

  await check(
    "a correct PIN unlocks: the private zone, and the shell with an audit row",
    async () => {
      const w = world();
      assert.deepEqual(await w.verify({ pin: RIGHT }), {
        status: 200,
        json: { ok: true },
        verified: true,
      });
      assert.deepEqual(await w.unlock(RIGHT), { status: 200, json: { ok: true }, verified: true });
      assert.deepEqual(w.audits, [{ userId: USER, event: "unlock", ...ORIGIN }]);
    },
  );

  await check("a new PIN is 6 to 12 digits", async () => {
    assert.equal(PIN_MIN_LENGTH, 6);
    assert.equal(PIN_MAX_DIGITS, 12);
    for (const bad of ["0000", "00000", "0".repeat(13), "00000a", "", "   ", null, undefined]) {
      assert.equal(validateNewPin(bad).ok, false, `${JSON.stringify(bad)} is refused`);
      const w = world(null);
      const res = await w.setup({ newPin: bad });
      assert.equal(res.status, 400, `${JSON.stringify(bad)} is a 400`);
      assert.deepEqual(w.saved, []);
    }
    assert.deepEqual(validateNewPin("0000"), { ok: false, error: "PIN must be 6–12 digits" });
    for (const good of ["000000", "0".repeat(12), " 000000 "]) {
      assert.equal(validateNewPin(good).ok, true, `${JSON.stringify(good)} is accepted`);
      const w = world(null);
      const res = await w.setup({ newPin: good });
      // Setting the PIN opens the zone (the route sets the unlock cookie).
      assert.deepEqual(res, { status: 200, json: { ok: true }, verified: true });
      assert.deepEqual(w.saved, [fakeHash(good.trim())]);
      assert.equal(w.verifyCalls(), 0, "a first PIN compares nothing");
    }
  });

  await check(
    "a PIN set before the rule (four digits) still works and can be changed",
    async () => {
      const w = world("0000");
      assert.equal((await w.verify({ pin: "0000" })).verified, true);
      assert.equal((await w.unlock("0000")).verified, true);
      // Changing it needs the old one, and a new one of the new length.
      assert.equal((await w.setup({ newPin: "1111", currentPin: "0000" })).status, 400);
      assert.equal(w.verifyCalls(), 2, "a refused new PIN is not a PIN check");
      assert.equal((await w.setup({ newPin: "111111", currentPin: "0000" })).status, 200);
      assert.deepEqual(w.saved, [fakeHash("111111")]);
    },
  );

  await check("requests that check nothing use no attempt", async () => {
    const w = world();
    for (let i = 0; i < 10; i++) {
      assert.equal((await w.verify({})).status, 400);
      assert.equal((await w.verify(undefined)).status, 400);
      assert.equal((await w.setup(undefined)).status, 400);
      assert.equal((await w.setup({ newPin: "111111" })).status, 400);
      assert.equal((await w.disable({})).status, 400);
      assert.equal((await w.disable(undefined)).status, 400);
    }
    assert.equal(w.verifyCalls(), 0);
    assert.equal((await w.verify({ pin: RIGHT })).verified, true);
  });

  // ── Skif SRM-8: no PIN, nothing PIN-gated opens; only setup runs ────────
  await check(
    "no PIN: unlocking the zone or the shell is 403 pin-setup-required, nothing compared",
    async () => {
      const none = world(null);
      for (const body of [undefined, {}, { pin: RIGHT }, { pin: "" }]) {
        const res = await none.verify(body);
        assert.equal(res.status, 403);
        assert.equal(res.json.code, "pin-setup-required");
        assert.equal(res.verified, undefined, "no unlock cookie");
      }
      const shell = await none.unlock(RIGHT);
      assert.equal(shell.status, 403);
      assert.equal(shell.json.code, "pin-setup-required");
      assert.equal(shell.verified, undefined);
      assert.equal(none.verifyCalls(), 0);
      assert.deepEqual(none.audits, [], "no failed-attempt rows for a PIN that does not exist");
    },
  );
  await check("no PIN: setup is the one thing that runs, and it opens the zone", async () => {
    const none = world(null);
    const res = await none.setup({ newPin: "246810" });
    assert.deepEqual(res, { status: 200, json: { ok: true }, verified: true });
    assert.deepEqual(none.saved, [fakeHash("246810")]);
  });

  console.log(`\npin attempts: ${passed} checks passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
