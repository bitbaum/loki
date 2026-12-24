/**
 * Where the time of a project's sessions went (R139): each minute under one
 * cause, read from the run ledger, the most time first.
 *
 * Run: npx tsx scripts/test/session-waits.ts
 */
import assert from "node:assert/strict";
import { analyze } from "@/lib/analyzer/findings";
import { stretchesOf, waitFindings, type LedgerRun } from "@/lib/analyzer/waits";
import { askingReason } from "@/lib/session-waiting-events";

const T0 = Date.parse("2026-12-23T06:00:00Z");
const min = (n: number) => T0 + n * 60_000;
const run = (
  id: string,
  events: Array<[string, number, string?]>,
  finished: number | null = null,
): LedgerRun => ({
  id,
  startedAt: min(events[0]![1]),
  finishedAt: finished === null ? null : min(finished),
  events: events.map(([kind, at, reason]) => ({ kind, at: min(at), reason: reason ?? null })),
});
const window = { from: T0, to: min(600) };
const shape = (r: LedgerRun, w = window) =>
  stretchesOf(r, w).map((s) => `${s.kind} ${(s.to - s.from) / 60_000}`);

const asked = run(
  "a",
  [
    ["dispatched", 0],
    ["claimed", 2],
    ["generating", 6],
    ["progress", 10],
    ["blocked", 15, askingReason("question")],
    ["progress", 27],
    ["handoff", 30],
  ],
  40,
);
assert.deepEqual(shape(asked), ["start 6", "working 9", "answer 12", "working 3", "quiet 10"]);
assert.equal(
  stretchesOf(asked, window).reduce((n, s) => n + s.to - s.from, 0),
  40 * 60_000,
  "every minute once",
);

const spent = run(
  "b",
  [
    ["generating", 0],
    ["blocked", 5, askingReason("limit")],
  ],
  125,
);
assert.deepEqual(shape(spent), ["working 5", "limit 120"]);
assert.deepEqual(
  shape(
    run(
      "c",
      [
        ["generating", 0],
        ["blocked", 1, "git push failed"],
      ],
      4,
    ),
  ),
  ["working 1", "stopped 3"],
);
assert.deepEqual(shape(run("d", [["progress", 0]], 25)), ["working 10", "quiet 15"]);
assert.deepEqual(shape(spent, { from: min(65), to: min(95) }), ["limit 30"], "cut to the window");
assert.deepEqual(shape(run("e", [["recorded", 0]], 5)), [], "nothing said, nothing claimed");

const found = waitFindings([asked, spent], window);
assert.deepEqual(
  found.map((f) => [f.id, f.lostSeconds]),
  [
    ["sessions-limit", 7200],
    ["sessions-asking", 720],
    ["sessions-quiet", 600],
    ["sessions-starting", 360],
  ],
);
assert.match(found[1]!.headline, /^1 session waited 12 min for an answer from you\.$/);
assert.deepEqual(waitFindings([], window), []);

const report = analyze(
  [],
  { repo: "o/r", isPrivate: false, from: "2026-12-16T00:00:00Z", to: "2026-12-24T00:00:00Z" },
  found,
);
assert.equal(report.findings[0]?.id, "sessions-limit", "in one list with the checks");
console.log("session-waits: ok");
