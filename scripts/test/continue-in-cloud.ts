/**
 * "Continue in the cloud" (lib/continue-in-cloud): a session on this
 * computer moves to the cloud builder through git and what Loki remembers.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cloudContinuePrompt,
  continueRefusal,
  handoffBranch,
  HANDOFF_WAIT_MINUTES,
  localHandoffPrompt,
} from "../../src/lib/continue-in-cloud";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};
const now = new Date("2026-12-07T23:41:09.123Z");

check("one branch per hand-off, a name git accepts", () => {
  assert.equal(handoffBranch("Loki", now), "loki/continue/loki-20261207-234109");
  assert.equal(handoffBranch("Heidi~8ff7d94e", now), "loki/continue/heidi-20261207-234109");
  assert.equal(handoffBranch("../@{x}..", now), "loki/continue/x-20261207-234109");
  assert.equal(handoffBranch("~~~", now), "loki/continue/session-20261207-234109");
  assert.match(handoffBranch("a".repeat(200), now), /^loki\/continue\/a{40}-\d{8}-\d{6}$/);
});

check("this computer's agent commits everything, pushes, and writes the hand-off", () => {
  const p = localHandoffPrompt("loki/continue/x-1");
  assert.match(p, /Commit ALL your work/);
  assert.match(p, /git push -u origin loki\/continue\/x-1/);
  assert.match(p, /last commit's message the hand-off/);
  assert.match(p, /Do not open a pull request/);
});

check("the cloud waits for the push, and has a way on when it never comes", () => {
  const asked = cloudContinuePrompt({
    branch: "b",
    handoffAsked: true,
  });
  assert.match(asked, new RegExp(`up to ${HANDOFF_WAIT_MINUTES} minutes`));
  assert.match(asked, /git checkout -B b FETCH_HEAD/);
  assert.match(asked, /If it never arrives/);
  const off = cloudContinuePrompt({
    branch: "b",
    handoffAsked: false,
  });
  assert.match(off, /not connected/);
  assert.doesNotMatch(off, /every 30 seconds/);
  assert.doesNotMatch(off, /```/);
});

check("it refuses with a reason a person can act on", () => {
  const ok = { cloudBuilderAllowed: true, cloudOnline: true, project: { gitCloneable: true } };
  assert.equal(continueRefusal(ok), null);
  assert.equal(continueRefusal({ ...ok, cloudBuilderAllowed: false })?.status, 403);
  assert.equal(continueRefusal({ ...ok, project: null })?.status, 404);
  assert.match(
    continueRefusal({ ...ok, project: { gitCloneable: false } })!.error,
    /git repository/,
  );
  assert.match(continueRefusal({ ...ok, cloudOnline: false })!.error, /offline/);
});

check("the cloud session never takes the tab of one already running there", () => {
  const run = readFileSync("src/lib/continue-in-cloud-run.ts", "utf8");
  assert.match(run, /deriveRunTab\(project!\.name, randomUUID\(\)\)/);
  assert.match(run, /channel: "cloud"/);
  assert.doesNotMatch(run, /lastTranscript|lastScreen|conversationExcerpt|screenExcerpt/);
  assert.match(run, /if \(handoffAsked\)/);
});

console.log(`continue-in-cloud: ${n} checks passed`);
