/**
 * A requested site always ends in a word to the person who asked: built, not
 * built, or never taken. And one the runner would never build is refused at
 * the door with the way that does work.
 *
 * Run: npx tsx scripts/test/new-site-notice.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NEW_SITE_NOT_SERVED,
  newSiteNotice,
  WEBSITE_START_URL,
} from "../../src/lib/hosted-runner/new-site-notice";

const built = newSiteNotice("built", { title: "Bakery", host: "bakery.orangecat.ch" });
assert.equal(built.title, "Bakery is built");
assert.equal(built.url, "https://bakery.orangecat.ch");

for (const ending of ["stopped", "refused", "not-taken"] as const) {
  const n = newSiteNotice(ending, { title: "Bakery" });
  assert.equal(n.title, "Bakery was not built");
  assert.match(n.body, /start a website in Loki instead/);
  // A notice with no button is never delivered (lib/notify/policy).
  assert.equal(n.buttons[0]?.[0]?.url, WEBSITE_START_URL);
  assert.doesNotMatch(n.body, /LOKI_|script|runner|—|!/);
}
assert.ok(NEW_SITE_NOT_SERVED.includes(WEBSITE_START_URL));

// Asked before anything is queued, and only for a site with its own code.
const door = readFileSync("src/lib/hosted-runner/provision.ts", "utf8");
const body = door.slice(door.indexOf("export async function requestNewSite"));
const at = (s: string) => body.indexOf(s);
assert.ok(at("createDataSite(") < at("hostedRunnerServes("));
assert.ok(at("hostedRunnerServes(") < at("enqueueHostedNewSiteCommand("));

// Every ending the runner writes on the command is also told.
const runner = readFileSync("scripts/hosted-runner.ts", "utf8");
const tick = runner.slice(
  runner.indexOf("async function tickNewSite"),
  runner.indexOf("/** Claim + execute one hosted command"),
);
assert.equal(
  tick.match(/markCommandExecuted\(/g)?.length,
  tick.match(/await tellNewSiteEnding\(/g)?.length,
);

// Marked, not deleted, before the backlog is cleared.
const queue = readFileSync("src/db/queries/pending-commands.ts", "utf8");
const purge = queue.slice(queue.indexOf("export async function purgeStalePendingCommands"));
assert.ok(purge.indexOf("NEW_SITE_NOT_TAKEN") < purge.indexOf(".delete(pendingCommands)"));
console.log("new site notice: ok");
