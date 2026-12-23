/** What is going on in a session, from the index alone (R68). */
import assert from "node:assert/strict";
import { sessionNow } from "../../src/lib/session-now";

const now = Date.parse("2026-12-23T09:00:00Z");
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const base = {
  state: "working" as const,
  waitingReason: null,
  activity: null,
  lastActivityAt: ago(2),
  lastOutputAt: null,
  heavyLockWaitSince: null,
};
const step = (stalled: boolean, min: number) => ({
  startedAt: now - 3_600_000,
  lastActivityAt: now - min * 60_000,
  lastAction: "Running the unit tests",
  stalled,
});
const GB = 1024 ** 3;

const working = sessionNow({ ...base, activity: step(false, 2) }, now);
assert.deepEqual(working, {
  now: "Working. Running the unit tests.",
  needs: null,
  updated: "2m ago",
});

const stalled = sessionNow({ ...base, lastActivityAt: ago(12), activity: step(true, 12) }, now);
assert.equal(stalled.now, "Stalled. Last step: Running the unit tests.");
assert.ok(stalled.needs);

const asks = (waitingReason: "permission" | "question" | "sign_in" | "limit" | "ci" | null) =>
  sessionNow({ ...base, state: "waiting", waitingReason }, now);
assert.match(asks("permission").needs!, /yes or no/);
assert.match(asks("sign_in").needs!, /sign in/);
assert.match(asks("limit").needs!, /no usage left/);
assert.ok(asks(null).needs, "a session that waits always says it needs you");
assert.deepEqual([asks("ci").now, asks("ci").needs], ["Waiting for the checks to finish.", null]);

assert.match(sessionNow({ ...base, heavyLockWaitSince: ago(1) }, now).now, /its turn/);
assert.equal(sessionNow({ ...base, state: "idle" }, now).needs, null);
assert.match(sessionNow({ ...base, state: "idle", unsentInput: true }, now).needs!, /not sent/);
assert.match(
  sessionNow({ ...base, memory: { heldBytes: 4.7 * GB, capBytes: 5 * GB } }, now).needs!,
  /^Memory: near its limit/,
);
assert.equal(sessionNow({ ...base, lastActivityAt: null }, now).updated, null);
console.log("session-now: ok");
