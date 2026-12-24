/**
 * One session by ear (R60): a spoken yes answers only the question asked, an
 * unclear sentence answers nothing, and progress is said once.
 * Run: npx tsx scripts/test/session-talk.ts
 */
import assert from "node:assert/strict";
import { questionAloud, sessionMoved, spokenChoice } from "../../src/lib/voice/session-talk";

const choices = [
  { label: "Yes", keys: "1" },
  { label: "Yes, and don't ask again for git commands", keys: "2" },
  { label: "No, and tell Claude what to do differently", keys: "3" },
];
const keys = (said: string) => spokenChoice(said, choices)?.keys ?? null;
assert.equal(keys("Approve."), "1");
assert.equal(keys("yes"), "1");
assert.equal(keys("Deny"), "3");
assert.equal(keys("No."), "3");
assert.equal(keys("number two"), "2", "an answer that lasts is given by its number");
assert.equal(keys("the third one"), "3");
assert.equal(keys("number seven"), null);
assert.equal(keys("yes but use the other folder please"), null, "more than a yes is not a yes");
assert.equal(keys("what does it do"), null);
assert.equal(
  spokenChoice("yes", [
    { label: "Yes, always", keys: "1" },
    { label: "No", keys: "2" },
  ]),
  null,
  "a lasting yes is never the answer to a plain yes",
);
assert.match(questionAloud({ lines: ["Run git push?"], choices }), /Run git push\? 1: Yes\. 2: /);

const working = { state: "working", now: "Working. Reading the tests.", needs: null };
const next = { ...working, now: "Working. Running the tests." };
const failed = {
  state: "failed",
  now: "Its last run failed.",
  needs: "Look at what it printed.",
};
assert.equal(sessionMoved(null, working, false), null, "the first look is not news");
assert.equal(sessionMoved(working, working, false), null);
assert.equal(sessionMoved(working, next, false), next.now);
assert.equal(sessionMoved(working, next, true), null, "only what matters");
assert.equal(sessionMoved(working, failed, true), "Its last run failed. Look at what it printed.");
assert.match(sessionMoved(working, { ...working, state: "idle" }, true) ?? "", /^It finished/);
assert.equal(sessionMoved(working, null, false), "The session has ended.");
console.log("✓ session-talk");
