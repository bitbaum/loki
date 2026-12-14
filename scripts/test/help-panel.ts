// Help and report a problem (config/docs-guides, components/shell/HelpPanel;
// redesign PRD 6.2, sheets u-help-*). The guides are one list for the
// Documentation page and the panel; the search is over them.
import assert from "node:assert/strict";
import fs from "node:fs";
import { DOCS_GUIDES, matchGuides } from "../../src/config/docs-guides";
import { isRealPage } from "./lib/real-route";

// The sheet's three guides lead, in its order, with its words.
assert.deepEqual(
  DOCS_GUIDES.slice(0, 3).map((g) => [g.title, g.short]),
  [
    ["Quickstart", "From a new account to a site"],
    ["Install Loki Desktop", "Linux, Windows, Apple Silicon"],
    ["Feedback widget", "A feedback button on your site"],
  ],
);
// Every guide opens a page that exists.
for (const guide of DOCS_GUIDES)
  assert.ok(
    isRealPage(guide.href.split("#")[0]!),
    `${guide.title} opens a real page (${guide.href})`,
  );

// The search: every word typed, anywhere in a guide's title or words.
assert.equal(matchGuides("").length, DOCS_GUIDES.length);
assert.deepEqual(
  matchGuides("desktop").map((g) => g.id),
  ["desktop"],
);
assert.deepEqual(
  matchGuides("feedback BUTTON").map((g) => g.id),
  ["widget"],
);
assert.deepEqual(
  matchGuides("widget").map((g) => g.id),
  ["widget", "runs-without-you"],
);
assert.deepEqual(
  matchGuides("pricing"),
  [],
  "it says nothing matches; it does not show everything",
);

// One list: the Documentation page reads the same guides.
const docs = fs.readFileSync("src/app/docs/page.tsx", "utf8");
assert.match(docs, /DOCS_GUIDES\.map/);
assert.doesNotMatch(
  docs,
  /title: "Quickstart"/,
  "the Documentation page keeps no copy of the list",
);

// The account menu's Help row opens the panel, and a report still goes
// through the one feedback sheet (or the help page where there is none).
const menu = fs.readFileSync("src/components/shell/AccountMenu.tsx", "utf8");
assert.match(menu, /onSelect: \(\) => setHelpOpen\(true\)/);
assert.match(menu, /openFeedback\(\(\) => router\.push\(help\?\.href \?\? "\/support"\)\)/);
const panel = fs.readFileSync("src/components/shell/HelpPanel.tsx", "utf8");
assert.doesNotMatch(panel, /<textarea/, "the panel has no second place to write a report");
// Its words are in the message catalogue since R3.1; the panel asks for them.
assert.match(panel, /t\("help\.reportWhat"\)/);
assert.match(
  fs.readFileSync("src/messages/en.json", "utf8"),
  /"reportWhat": "Say what went wrong\. Loki attaches this page and the time\."/,
);
console.log("help-panel: ok");
