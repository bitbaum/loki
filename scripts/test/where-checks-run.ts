/**
 * The whole suite starts in one place. Checked: a computer is refused with
 * words that say what to do, GitHub's runner is not, a reason given in words
 * lets it through, and the setting "here" lets everything run.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { readSetting, wholeSuiteRefusal } from "../ci/where-checks-run";

const setting = readSetting();
assert.ok(setting.whole === "github" || setting.whole === "here");

const github = { whole: "github" as const, why: "GitHub runs it." };
const refused = wholeSuiteRefusal(github, {});
assert.ok(refused);
// Clear and actionable: what was refused, why, and the exact next commands.
for (const part of [
  "does not run on this computer",
  "GitHub runs it.",
  "git push",
  "scripts/test/",
  "LOKI_WHOLE_SUITE_HERE",
])
  assert.ok(refused.includes(part), `the refusal does not say: ${part}`);

assert.equal(wholeSuiteRefusal(github, { GITHUB_ACTIONS: "true" }), null);
assert.equal(wholeSuiteRefusal(github, { CI: "1" }), null);
assert.equal(wholeSuiteRefusal(github, { LOKI_WHOLE_SUITE_HERE: "GitHub is down today" }), null);
// A reason has to be a reason.
assert.ok(wholeSuiteRefusal(github, { LOKI_WHOLE_SUITE_HERE: "1" }));
assert.equal(wholeSuiteRefusal({ whole: "here" }, {}), null);
// One computer by name: it runs there, and every other one is told where.
const atelier = { whole: "here" as const, machine: "atelier" };
assert.equal(wholeSuiteRefusal(atelier, {}, "atelier"), null);
assert.ok(wholeSuiteRefusal(atelier, {}, "laptop")?.includes("It runs on atelier."));
assert.equal(wholeSuiteRefusal(atelier, { CI: "1" }, "laptop"), null);

// Everything that can start the whole suite asks the same setting.
assert.match(fs.readFileSync("scripts/test-unit.ts", "utf8"), /wholeSuiteRefusal\(/);
assert.match(fs.readFileSync(".husky/pre-push", "utf8"), /where-checks-run\.json/);

console.log(
  `✓ where-checks-run: the whole suite runs on ${setting.whole}; a computer is told what to do instead`,
);
