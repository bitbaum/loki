// A session closes by itself once its change is live, and never while there is
// anything else in it (R151).
import assert from "node:assert/strict";
import { LIVE_CLOSE_QUIET_MS, mayCloseWhenLive } from "../../src/lib/finished-session-close";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const row: Parameters<typeof mayCloseWhenLive>[0] = {
  tab: "shop~ab12",
  runId: "run-1",
  origin: "loki_pty",
  liveness: "live_pty",
  state: "done",
  lastOutputAt: new Date(NOW - LIVE_CLOSE_QUIET_MS - 1000).toISOString(),
  lastActivityAt: null,
  unsentInput: false,
  keptOpen: null,
  machine: "cloud",
};
const may = (patch: Partial<typeof row>, run = "run-1") =>
  mayCloseWhenLive({ ...row, ...patch }, run, NOW);

assert.equal(may({}), true);
assert.equal(may({ state: "idle", machine: "local" }), true);
assert.equal(may({}, "run-0"), false, "it was given something else since");
assert.equal(may({ tab: "shop" }), false, "a project's own session is not one piece of work");
assert.equal(may({ state: "working" }), false);
assert.equal(may({ state: "waiting" }), false, "it asks something");
assert.equal(may({ unsentInput: true }), false, "somebody is typing");
assert.equal(may({ keptOpen: "uncommitted" }), false, "its machine closes it when it is free");
assert.equal(may({ lastOutputAt: new Date(NOW - 60_000).toISOString() }), false, "still warm");
assert.equal(may({ lastOutputAt: null }), false, "not known is not quiet");
assert.equal(may({ origin: "hook" as typeof row.origin }), false, "not Loki's to close");
console.log("finished-session-close: ok");
