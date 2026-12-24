/**
 * Sessions heal themselves (redesign PRD R136): which stops are brought back,
 * what the resumed agent is told, and what the person reads.
 *
 * Run: npx tsx scripts/test/session-heal.ts
 */
import assert from "node:assert/strict";
import { healBrief, healPlan } from "@/lib/session-heal";
import {
  endOfOwnExit,
  endsToAnnounce,
  sessionEndReason,
  sessionEndUnexpected,
  type SessionEnd,
} from "@/lib/session-end";

const now = Date.parse("2026-12-22T19:00:00Z");
const end: SessionEnd = {
  tab: "loki~4a6dbded",
  why: "crash",
  at: "2026-12-22T18:57:00Z",
  unexpected: true,
  folder: "/w/loki-4a6dbded/4a6dbded",
  provider: "claude",
  task: "finish the redesign",
  heldBytes: 7.42 * 1024 ** 3,
  capBytes: 7.52 * 1024 ** 3,
};

assert.equal(healPlan(end, [], now).kind, "resume");
assert.equal(healPlan({ ...end, why: "over-memory" }, [], now).kind, "resume");
assert.equal(healPlan({ ...end, unexpected: false, why: "closed" }, [], now).kind, "leave");
assert.equal(healPlan({ ...end, why: "runner-restart" }, [], now).kind, "leave");
assert.equal(healPlan({ ...end, why: "quota" }, [], now).kind, "say");
assert.equal(healPlan({ ...end, folder: undefined }, [], now).kind, "say");
const three = [now - 1_000, now - 2_000, now - 3_000];
assert.equal(healPlan(end, three, now).kind, "say", "stops retrying after three in an hour");
assert.equal(healPlan(end, [now - 2 * 60 * 60_000, ...three.slice(1)], now).kind, "resume");

// Leaving an AI tool is not a crash: nothing brings back what a person left.
assert.equal(endOfOwnExit({ exitCode: 0 }, false), "exit");
assert.equal(endOfOwnExit({ exitCode: 130 }, false), "exit", "left with Ctrl-C");
assert.equal(endOfOwnExit({ exitCode: 137 }, false), "crash");
assert.equal(endOfOwnExit({ exitCode: 0, signal: 9 }, false), "crash");
assert.equal(endOfOwnExit({ exitCode: 0 }, true), "quota");
// Closing Loki Desktop is the person's doing: listed with the reason, no alarm.
assert.equal(sessionEndUnexpected("app-closed", true), false);
assert.match(
  sessionEndReason({ why: "app-closed", at: end.at }, now, "Europe/Zurich"),
  /^Loki Desktop was closed today 19:57 and this session ended with it\.$/,
);

const brief = healBrief(end, { lastCommit: "abc1234 fix: x", uncommitted: [" M a.ts"] });
for (const part of ["7.4 GB of 7.5 GB", end.folder!, "abc1234", "M a.ts", "finish the redesign"]) {
  assert.ok(brief.includes(part), `the brief names ${part}: ${brief}`);
}

const going = healBrief(end, {
  lastCommit: null,
  uncommitted: [],
  lastAsked: { text: "Finish R74, then R61", at: "2026-12-22T18:00:00.000Z", since: ["feat: R74"] },
});
assert.match(going, /last thing you were asked \(2026-12-22 18:00 UTC\): Finish R74, then R61/);
assert.match(going, /Committed since then: feat: R74\./);

const resumed = { ...end, resumedAt: "2026-12-22T18:58:00Z" };
assert.match(
  sessionEndReason({ ...resumed, exitCode: 137 }, now, "Europe/Zurich"),
  /The session stopped unexpectedly today 19:57, holding 7\.4 GB of 7\.5 GB \(exit code 137: killed\)\. Loki resumed it today 19:58\./,
);
assert.equal(endsToAnnounce([resumed], [end.tab], now).length, 1, "a resumed stop is still told");
assert.equal(endsToAnnounce([end], [end.tab], now).length, 0);
console.log("session-heal: ok");
