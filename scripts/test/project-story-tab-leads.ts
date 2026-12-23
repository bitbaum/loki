/**
 * A project's story is on the first thing its page shows, and it is called
 * Story.
 *
 * The fields under it (mission, customers, problem, solution…) brief EVERY
 * AI tool dispatched to the project. It used to be "Context", tab 4 of 6,
 * behind Feedback and Plan, and the owner looking for where to tell Skif's
 * story could not find it (2026-09-25). It then led as its own tab.
 *
 * The 2026-12 redesign fixes the project's tabs as Overview · PRD · Sessions
 * · Site · Feedback · Share · Settings (PRD 4.1 rule 3) and puts the story on
 * the Overview as a first-class section (PRD 9C.3). So this now pins both:
 * the tab set and its order, and that the story is on the Overview under the
 * heading "Story", reachable by the old #context link.
 *
 * Run: npx tsx scripts/test/project-story-tab-leads.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(
  join(__dirname, "../../src/components/projects/ProjectWorkspaceView.tsx"),
  "utf8",
);

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

// Every tab id in declaration order: plain entries and the conditional spreads.
const ids = [...src.matchAll(/^\s+id: "([a-z]+)",\s*$/gm)].map((m) => m[1]);
assert(
  JSON.stringify(ids) ===
    JSON.stringify(["now", "prd", "sessions", "site", "feedback", "share", "settings"]),
  `the project's tabs, in the PRD's order (got ${JSON.stringify(ids)})`,
);

// The story is on the Overview: between the Overview's id and the PRD tab's.
const overview = src.slice(src.indexOf('id: "now"'), src.indexOf('id: "prd"'));
assert(/<div id="context"/.test(overview), "the story is on the Overview, at #context");
assert(
  /<h2 className="ui-ptab-heading">Story<\/h2>/.test(overview),
  'it is under the heading "Story", not engineer-speak',
);
assert(/ProjectContextEditor/.test(overview), "the fields that brief the AI tool are there");
assert(
  /anchors: \[[^\]]*"context"[^\]]*\]/.test(overview),
  "a link to #context opens the Overview at the story",
);

// The tabs that were folded keep their links.
const sessions = src.slice(src.indexOf('id: "sessions"'), src.indexOf('id: "site"'));
assert(/anchors: \[[^\]]*"activity"[^\]]*\]/.test(sessions), "#activity opens Sessions");
const share = src.slice(src.indexOf('id: "share"'), src.indexOf('id: "settings"'));
assert(/anchors: \["people"\]/.test(share), "#people opens Share");
assert(/anchors: \[[^\]]*"plan"[^\]]*\]/.test(overview), "#plan opens the Overview");

console.log("✓ project story tab leads");
