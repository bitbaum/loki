/**
 * An open shell stream ends when nobody has typed for the idle limit, or when
 * the unlock it was opened with is past its overall limit.
 *
 * Calls the pure helpers in lib/shell-unlock-token.ts with unlock values made
 * here under a made-up secret.
 * Run: npx tsx scripts/test/shell-stream-lock.ts
 */
import assert from "node:assert/strict";
import { SHELL_IDLE_MS, SHELL_UNLOCK_MAX_MS } from "@/lib/shell-session";
import {
  checkShellUnlock,
  createShellUnlock,
  shellUnlockExpired,
  shouldLockStream,
  touchShellUnlock,
} from "@/lib/shell-unlock-token";

process.env.AUTH_SECRET = "fake-secret-for-the-shell-stream-lock-test";

const USER = "00000000-0000-4000-8000-00000000000a";
const T0 = 1_800_000_000_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;

let passed = 0;
function check(label: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

assert.equal(SHELL_UNLOCK_MAX_MS, 60 * MINUTE);
assert.equal(SHELL_IDLE_MS, 10 * MINUTE);
const unlock = createShellUnlock(USER, T0);

check("an unlock is live at 59:59 and at 60:00, expired at 60:01", () => {
  assert.equal(shellUnlockExpired(unlock, T0), false);
  assert.equal(shellUnlockExpired(unlock, T0 + 59 * MINUTE + 59 * SECOND), false);
  assert.equal(shellUnlockExpired(unlock, T0 + 60 * MINUTE), false);
  assert.equal(shellUnlockExpired(unlock, T0 + 60 * MINUTE + SECOND), true);
  // The same boundary the cookie check itself uses.
  assert.equal(checkShellUnlock(unlock, USER, T0 + 60 * MINUTE + SECOND), "expired");
});

check("a value that cannot be read counts as expired", () => {
  for (const bad of ["", undefined, null, "garbage", "a:b:c:d", `${USER}::${T0}:sig`, "1:2:3"]) {
    assert.equal(shellUnlockExpired(bad, T0), true, JSON.stringify(bad));
  }
});

check("typing does not move the overall limit", () => {
  const touched = touchShellUnlock(unlock, USER, T0 + 9 * MINUTE);
  assert.ok(touched);
  assert.equal(shellUnlockExpired(touched, T0 + 60 * MINUTE), false);
  assert.equal(shellUnlockExpired(touched, T0 + 60 * MINUTE + SECOND), true);
});

const openedAt = T0 + MINUTE;

check("a healthy stream stays open", () => {
  assert.equal(
    shouldLockStream({ unlockToken: unlock, lastActivity: undefined, openedAt, now: openedAt }),
    false,
  );
  assert.equal(
    shouldLockStream({
      unlockToken: unlock,
      lastActivity: T0 + 50 * MINUTE,
      openedAt,
      now: T0 + 59 * MINUTE,
    }),
    false,
  );
});

check("an idle stream locks: from its opening, then from the last key", () => {
  assert.equal(
    shouldLockStream({
      unlockToken: unlock,
      lastActivity: undefined,
      openedAt,
      now: openedAt + SHELL_IDLE_MS,
    }),
    false,
  );
  assert.equal(
    shouldLockStream({
      unlockToken: unlock,
      lastActivity: undefined,
      openedAt,
      now: openedAt + SHELL_IDLE_MS + SECOND,
    }),
    true,
  );
  assert.equal(
    shouldLockStream({
      unlockToken: unlock,
      lastActivity: T0 + 20 * MINUTE,
      openedAt,
      now: T0 + 30 * MINUTE + SECOND,
    }),
    true,
  );
});

check("a stream whose unlock is past its limit locks, however recent the typing", () => {
  const now = T0 + 60 * MINUTE + SECOND;
  assert.equal(
    shouldLockStream({ unlockToken: unlock, lastActivity: now - SECOND, openedAt, now }),
    true,
  );
  assert.equal(
    shouldLockStream({
      unlockToken: unlock,
      lastActivity: T0 + 60 * MINUTE - SECOND,
      openedAt,
      now: T0 + 60 * MINUTE,
    }),
    false,
    "still open at exactly the limit",
  );
});

check("a stream with no readable unlock locks", () => {
  for (const bad of [undefined, null, "", "garbage"]) {
    assert.equal(
      shouldLockStream({ unlockToken: bad, lastActivity: openedAt, openedAt, now: openedAt }),
      true,
      JSON.stringify(bad),
    );
  }
});

console.log(`\nshell stream lock: ${passed} checks passed`);
