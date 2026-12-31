/**
 * Each host result maps to one viewer screen, and the countdowns come from
 * the named constants.
 * Run: npx tsx scripts/test/remote-outcomes.ts
 */
import assert from "node:assert/strict";
import {
  formatCountdown,
  outcomeFromReason,
  REMOTE_CONNECT_TIMEOUT_MS,
  REMOTE_CONSENT_TIMEOUT_MS,
} from "../../src/lib/remote-session";
import { captureFixes, hostOsId } from "../../src/components/compute/remote/RemoteScreen";

assert.equal(REMOTE_CONSENT_TIMEOUT_MS, 120_000);
assert.equal(REMOTE_CONNECT_TIMEOUT_MS, 30_000);
assert.equal(formatCountdown(102_000), "1:42");
assert.equal(outcomeFromReason("timed-out"), "timed-out");
assert.equal(outcomeFromReason("declined"), "declined");
assert.equal(outcomeFromReason("not-shared"), "declined");
assert.equal(outcomeFromReason("cannot-capture"), "cannot-capture");
assert.equal(outcomeFromReason("offline"), "offline");
assert.equal(outcomeFromReason("locked"), "locked");
assert.equal(outcomeFromReason("waiting-host"), null);
assert.equal(outcomeFromReason("view-only"), null);
assert.equal(hostOsId("Linux x86_64"), "linux");
assert.equal(hostOsId("MacIntel"), "mac");
assert.equal(hostOsId("darwin"), "mac");
assert.equal(hostOsId(""), null);
assert.equal(hostOsId("Win32"), "windows");
assert.equal(captureFixes("G's laptop")[0]?.id, "linux");

console.log("remote-outcomes: ok");
