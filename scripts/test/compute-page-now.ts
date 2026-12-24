/**
 * Compute's one picture (R75, R94): running, tools, next job; ended sessions
 * never wait; GitHub counts as compute.
 *
 * Run: npx tsx scripts/test/compute-page-now.ts
 */
import assert from "node:assert/strict";
import { computePageNow, ciForCompute, meterTone } from "../../src/lib/compute/page-now";
import {
  groupSessions,
  readableSessionName,
  isWaitingSession,
} from "../../src/lib/compute/session-groups";
import { failedCheckWords } from "../../src/lib/compute/tool-check";
import type { CapacitySummary } from "../../src/lib/compute/capacity";

const capacity: CapacitySummary = {
  works: [{ tool: "Claude Code", where: ["Loki Cloud"], left: 0.4 }],
  out: [{ tool: "Codex", where: "Loki Cloud", until: "Sat 26 Dec" }],
  off: ["Grok"],
  next: "The next job goes to Claude Code on Loki Cloud and starts at once.",
  local: [],
  advice: [],
};

const idle = computePageNow({
  machines: [
    {
      id: "cloud",
      name: "Loki Cloud",
      online: true,
      sessions: [
        {
          tab: "old",
          name: "Finished work",
          aiTool: "Claude Code",
          model: null,
          state: "waiting",
          line: "Ended",
        },
      ],
    },
  ],
  ciJobs: [],
  ciRead: true,
  capacity,
});
assert.equal(idle.running, false);
assert.equal(idle.runningLine, "Nothing is running anywhere.");
assert.equal(idle.waiting.length, 0);
assert.match(idle.worksLine, /Claude Code/);
assert.match(idle.outLine, /back Sat 26 Dec/);
assert.match(idle.offLine ?? "", /turned off on purpose/);

const busy = computePageNow({
  machines: [
    {
      id: "local",
      name: "g-latitudee7470",
      online: true,
      sessions: [
        {
          tab: "loki",
          name: "Redesign",
          aiTool: "Claude Code",
          model: null,
          state: "working",
          line: "Working",
        },
      ],
    },
  ],
  ciJobs: [{ conclusion: null, status: "in_progress" }],
  ciRead: true,
  capacity,
});
assert.equal(busy.running, true);
assert.match(busy.runningLine, /Redesign/);
assert.match(busy.runningLine, /1 check runs on GitHub/);
assert.doesNotMatch(busy.runningLine, /Nothing is running/);

// GitHub's machines are compute too: a run there is named, and "nothing
// anywhere" is only said when GitHub could be read.
const github = (live: boolean, ciRead: boolean) =>
  computePageNow({
    machines: [],
    ciJobs: live ? [{ conclusion: null, status: "in_progress" }] : [],
    ciRead,
    capacity,
  }).runningLine;
assert.equal(github(true, true), "No AI tool is working. 1 check runs on GitHub.");
assert.doesNotMatch(github(false, false), /Nothing is running anywhere/);

// The builder's own count and the page's say one thing (24 Dec 2026: "Nothing
// is running anywhere" beside a job told "2 of 2 working").
const placed = (placesTaken: number | null, startsWaiting: number) =>
  computePageNow({
    machines: [{ id: "cloud", name: "Loki Cloud", online: true, sessions: [], placesTaken }],
    ciJobs: [],
    ciRead: true,
    capacity,
    startsWaiting,
  }).runningLine;
assert.equal(
  placed(2, 2),
  "No AI tool is working now, but 2 sessions on Loki Cloud still hold places there. 2 jobs wait to start.",
);
assert.equal(placed(0, 1), "Nothing is running anywhere. 1 job waits to start.");
assert.equal(placed(null, 0), "Nothing is running anywhere.");

const grouped = groupSessions([
  {
    tab: "a",
    name: "Automated incident dispatch from bitbaum's monitoring",
    aiTool: "Claude Code",
    model: null,
    state: "waiting",
    line: "Waiting for your answer",
  },
  {
    tab: "b",
    name: "Automated incident dispatch from bitbaum's monitoring",
    aiTool: "Claude Code",
    model: null,
    state: "waiting",
    line: "Waiting for your answer",
  },
  {
    tab: "pid:9",
    name: "pid:9",
    aiTool: "Claude Code",
    model: null,
    state: "unknown",
    line: "Open",
  },
]);
assert.equal(grouped.length, 1);
assert.equal(grouped[0]!.count, 2);
assert.equal(readableSessionName("5a7e9040-a961-4c75-9abc-1234567890ab", "x"), "A session");
assert.equal(isWaitingSession("waiting", "ended_resumable"), false);
assert.equal(isWaitingSession("waiting", "live_pty"), true);

const ci = ciForCompute([
  {
    repo: "bitbaum/loki",
    conclusion: null,
    startedAt: "2026-12-23T08:00:00Z",
  },
  {
    repo: "bitbaum/loki",
    conclusion: "success",
    startedAt: "2026-12-23T07:00:00Z",
  },
  {
    repo: "bitbaum/loki",
    conclusion: "failure",
    startedAt: "2026-12-22T07:00:00Z",
  },
  {
    repo: "bitbaum/fleet",
    conclusion: "success",
    startedAt: "2026-12-23T06:00:00Z",
  },
]);
assert.equal(ci.running.length, 1);
assert.equal(ci.latest.length, 2);

assert.equal(meterTone(0.79), "neutral");
assert.equal(meterTone(0.8), "warn");
assert.equal(meterTone(0.96), "bad");

assert.equal(failedCheckWords("").status, "Could not check");
assert.equal(failedCheckWords("timeout talking to the tool").status, "Could not check");
assert.equal(failedCheckWords("the model refused").status, "Not working");

console.log("compute-page-now: ok");
