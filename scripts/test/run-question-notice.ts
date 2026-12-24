/**
 * A run that stops to ask is told to the person once per question. It waited
 * in silence before: only somebody looking at the session saw it.
 *
 * Run: npx tsx scripts/test/run-question-notice.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { questionNotice } from "../../src/lib/orchestration/question-notice";
import { isWorkingBeat, RUN_BLOCKED } from "../../src/lib/run-progress";

const run = {
  id: "11111111-1111-4111-8111-111111111111",
  projectKey: "bakery",
  payload: {
    projectKey: "bakery",
    projectPath: "/x",
    sessionTab: "bakery~11111111",
    ranOn: { channel: "cloud", hostname: null },
  },
};
const asked = questionNotice(run, "Allow npm install?");
assert.equal(asked.title, "bakery is asking you something");
assert.equal(asked.body, "Allow npm install? It waits until you answer.");
assert.match(asked.url, /source=cloud&project=bakery~11111111&run=11111111-/);
assert.match(questionNotice({ ...run, payload: null }, null).body, /permission to run a tool/);

const route = readFileSync("src/app/api/control/runs/[id]/progress/route.ts", "utf8");
assert.match(
  route,
  /live && blocked === RUN_BLOCKED\.PERMISSION\) void notifyRunQuestion\(/,
  "only an open run that asks is told; a sign-in or an ended agent has its own words",
);
// The right to tell is taken in the same statement that checks it.
const queries = readFileSync("src/db/queries/run-question.ts", "utf8");
const claim = queries.slice(queries.indexOf("export async function claimRunQuestion"));
assert.match(claim.slice(0, 1200), /\.where\([\s\S]*\$\{lastQuestion\} IS NULL OR \$\{another\}/);
// A blocked beat counts as a working one (isWorkingBeat), so only a beat that
// is not blocked may forget the question: else it is told on every beat.
assert.equal(isWorkingBeat({ outputBytes: 0, blocked: RUN_BLOCKED.PERMISSION }), true);
assert.match(route, /live && working && !blocked\) void notifyRunAnswered\(/);
console.log("run question notice: ok");
