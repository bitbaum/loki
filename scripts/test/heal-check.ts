/**
 * The check that kills a test session after a deploy (R136): what counts as
 * having come back, its words, and that nobody sees the test session.
 *
 * Run: npx tsx scripts/test/heal-check.ts
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import {
  CHECK_DID_NOT_RUN,
  healCheckDidNotRun,
  healCheckTab,
  healCheckWords,
  isHealCheckTab,
  judgeHealCheck,
  sanitizeHealCheck,
  waitForOneBox,
} from "@/lib/heal-check";
import { healBrief, healPlan } from "@/lib/session-heal";
import { healCheckNotice } from "@/lib/session-notices";
import {
  endedSessions,
  forgetSessionEnd,
  onSessionEnd,
  recordSessionEnd,
  updateSessionEnd,
} from "../../desktop/src/main/session-ends";

const tab = healCheckTab("0a1b2c3d");
assert.ok(isHealCheckTab(tab));
assert.equal(isHealCheckTab("loki~0a1b2c3d"), false);

// The end is written down as any other, and Loki's plan is to resume it.
const now = Date.now();
let told: string | null = null;
onSessionEnd((e) => (told = e.tab));
recordSessionEnd({ tab, why: "crash", folder: "/x", provider: "claude", exitCode: 137, now });
assert.equal(told, tab);
const read = () => endedSessions(now).find((e) => e.tab === tab)!;
assert.equal(healPlan(read(), [], now).kind, "resume");
updateSessionEnd(tab, { resumedAt: new Date(now + 24_000).toISOString() });

const good = {
  killedAt: now,
  end: read(),
  live: true,
  folder: "/x",
  expectedFolder: "/x",
  brief: healBrief(read(), { lastCommit: null, uncommitted: [] }),
  now: now + 25_000,
};
const ok = judgeHealCheck(good);
assert.deepEqual([ok.ok, ok.seconds, ok.problem], [true, 24, null]);
assert.equal(healCheckWords(ok), "A stopped test session was back after 24 seconds");
const problem = (change: Partial<typeof good> | { end: null }) =>
  judgeHealCheck({ ...good, ...change }).problem;
assert.match(problem({ end: null })!, /not written down/);
assert.match(problem({ live: false })!, /did not come back/);
assert.match(problem({ folder: "/y" })!, /another folder/);
assert.match(problem({ brief: null as never })!, /no note/);
assert.match(problem({ end: { ...read(), why: "over-memory" } })!, /over-memory/);
assert.match(problem({ killedAt: now - 60_000 })!, /84 seconds/);
assert.match(
  problem({ end: { ...read(), resumedAt: undefined, notResumed: "no folder" } })!,
  /not resumed: no folder/,
);

// A failed one is told once and while it is new; a good one is not.
const bad = judgeHealCheck({ ...good, live: false });
assert.equal(healCheckNotice(bad, now + 60_000).length, 1);
assert.equal(healCheckNotice(bad, now + 3 * 3_600_000).length, 0);
assert.equal(healCheckNotice(ok, now).length, 0);
assert.deepEqual(sanitizeHealCheck(JSON.parse(JSON.stringify(bad))), bad);
assert.equal(sanitizeHealCheck({ at: "x", ok: true }), null);

// A check that could not run says nothing about sessions: no alert, own words.
const notRun = { ...bad, problem: `${CHECK_DID_NOT_RUN}: the test session has 0 boxes` };
assert.equal(healCheckDidNotRun(notRun), true);
assert.equal(healCheckDidNotRun(bad), false);
assert.equal(healCheckNotice(notRun, now + 60_000).length, 0);
assert.match(healCheckWords(notRun), /^Not tested since the last update/);

// Its box is waited for: podman makes it after the terminal has opened.
async function boxes() {
  let looks = 0;
  const late = await waitForOneBox({
    boxes: async () => (++looks < 3 ? [] : ["box-1"]),
    open: () => true,
    everyMs: 1,
  });
  assert.deepEqual([late, looks], ["box-1", 3]);
  const none = { boxes: async () => [], everyMs: 1 };
  await assert.rejects(waitForOneBox({ ...none, open: () => false }), /ended before/);
  await assert.rejects(waitForOneBox({ ...none, open: () => true, maxMs: 5 }), /had not started/);
  const two = { boxes: async () => ["a", "b"], open: () => true };
  await assert.rejects(waitForOneBox(two), /2 boxes/);
  console.log("heal-check: ok");
}
void boxes().catch((e) => {
  console.error(e);
  process.exit(1);
});

forgetSessionEnd(tab);
// Its own only: in a run of the whole suite the tests share one folder.
assert.equal(read(), undefined, "it leaves nothing under Earlier");
