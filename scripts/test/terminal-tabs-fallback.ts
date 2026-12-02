// /terminal under a slow server (owner, 2026-12-02: the page timed out twice
// under memory pressure): it lists what it last saw, retries quietly, and
// never says "nothing running" when it only failed to ask.
// Run: npx tsx scripts/test/terminal-tabs-fallback.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseKeptList, sessionList } from "../../src/lib/terminal-tabs-fallback";

const base = { live: null, cached: null, loading: false, error: false };

// The server answered: its list, whatever was kept.
assert.deepEqual(sessionList({ ...base, live: ["loki"], cached: ["old"] }), {
  tabs: ["loki"],
  loading: false,
  unreachable: false,
});
// Still waiting on the first answer, a list kept from before: shown at once.
assert.deepEqual(sessionList({ ...base, cached: ["heidi", "loki"], loading: true }), {
  tabs: ["heidi", "loki"],
  loading: false,
  unreachable: false,
});
// Timed out, a list kept: still shown, no alarm — the poll tries again.
assert.deepEqual(sessionList({ ...base, cached: ["loki"], error: true }).tabs, ["loki"]);
// Waiting, nothing kept: loading.
assert.deepEqual(sessionList({ ...base, loading: true }), {
  tabs: [],
  loading: true,
  unreachable: false,
});
// Failed, nothing kept: retrying — not "no sessions".
assert.deepEqual(sessionList({ ...base, loading: true, error: true }), {
  tabs: [],
  loading: false,
  unreachable: true,
});
// An empty kept list is no evidence of anything.
assert.equal(sessionList({ ...base, cached: [], error: true }).unreachable, true);

assert.deepEqual(parseKeptList('["a","b"]'), ["a", "b"]);
assert.equal(parseKeptList("{nope"), null);
assert.equal(parseKeptList("[1,2]"), null);
assert.equal(parseKeptList(null), null);

// The list's request gives up and is retried; it no longer waits forever.
const hook = fs.readFileSync("src/components/terminal/use-terminal-tabs.ts", "utf8");
assert.ok(hook.includes("timeoutMs: SESSION_LIST_TIMEOUT_MS"), "the list request has a timeout");
const poll = fs.readFileSync("src/hooks/use-poll.ts", "utf8");
assert.ok(/inflight\?\.abort\(\)/.test(poll), "usePoll aborts a request that outlives its timeout");

console.log("✓ terminal-tabs-fallback: a slow server shows the last list and retries quietly");
