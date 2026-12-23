/**
 * Cancelling one run (R73): a queued run leaves the queue for good, a running
 * one is really stopped, and Activity never calls a queued run "Running".
 *
 * Run: npx tsx scripts/test/run-cancel.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cancelStep } from "@/lib/run-cancel";
import { buildActivityEvents, eventIsQueued, type RunSource } from "@/lib/activity-events";

const base = {
  dequeued: 0,
  starting: false,
  delivered: true,
  projectKey: "loki",
  sessionTab: null,
  runnerConnected: true,
};

assert.deepEqual(cancelStep({ ...base, dequeued: 1, delivered: false }), { kind: "close-only" });
assert.deepEqual(cancelStep({ ...base, delivered: false }), { kind: "close-only" });
assert.equal(cancelStep({ ...base, starting: true }).kind, "refuse");
assert.equal(cancelStep({ ...base, runnerConnected: false }).kind, "refuse");
assert.deepEqual(cancelStep({ ...base, sessionTab: "loki~1234abcd" }), {
  kind: "close-session",
  tab: "loki~1234abcd",
});
// The shared session may hold the person's own conversation: it stays open.
assert.deepEqual(cancelStep(base), { kind: "stop-turn", tab: "loki" });

const run: RunSource = {
  id: "r1",
  projectKey: "loki",
  adapter: "codex",
  intent: "custom",
  state: "waiting",
  outcome: null,
  summary: null,
  payload: null,
  startedAt: new Date(1_000_000),
  finishedAt: null,
};
const [queued] = buildActivityEvents({
  prompts: [],
  runs: [run],
  queuedRuns: new Map([["r1", "waiting for memory"]]),
  nowMs: 1_001_000,
});
assert.equal(queued.outcome, "queued");
assert.equal(queued.waitingFor, "waiting for memory");
assert.ok(eventIsQueued(queued));
const [taken] = buildActivityEvents({ prompts: [], runs: [run], nowMs: 1_001_000 });
assert.equal(taken.outcome, "running");

// Both ways out of the queue also mark the row claimed: that is the column the
// claim query reads, so a cancelled command can never be picked up later.
const queue = readFileSync("src/db/queries/pending-commands.ts", "utf8");
const stop = queue.slice(queue.indexOf("export async function stopWaitingOnStalledCommands"));
assert.match(stop.slice(0, stop.indexOf(".where(")), /claimedAt: new Date\(\)/);
const cancel = readFileSync("src/db/queries/run-cancel.ts", "utf8");
assert.match(cancel.slice(0, cancel.indexOf(".where(")), /claimedAt: new Date\(\)/);

console.log("run-cancel: ok");
