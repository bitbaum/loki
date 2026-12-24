/**
 * The Inbox page is the brief and the list, and nothing else.
 *
 * The old front door's whole control panel used to sit under the list: a
 * second composer, a second "needs you" and a second set of project cards. It
 * is gone, and what it held has a home of its own. This keeps both halves
 * true: nothing returns to the page, and an old link still opens what it
 * named.
 *
 * Run: npx tsx scripts/test/inbox-page-one-list.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { oldInboxLinkTarget } from "@/lib/inbox/old-links";

const read = (file: string) => readFileSync(file, "utf8");

// 1. The page.
const page = read("src/app/(app)/inbox/page.tsx");
const drawn = [...page.matchAll(/(?<!\w)<([A-Z]\w+)/g)].map((m) => m[1]);
assert.deepEqual(
  drawn.sort(),
  ["InboxList", "MorningBrief", "PageLayout", "PullToRefresh"],
  "the Inbox draws the brief and the list",
);
assert.ok(!existsSync("src/components/control/ControlPanel.tsx"), "the old panel is not kept");

// 2. What the panel held is somewhere else.
for (const [what, file, mounted] of [
  [
    "what is lined up for a project",
    "src/components/projects/ProjectWorkspaceView.tsx",
    "ProjectQueue",
  ],
  ["projects shared with you", "src/app/(app)/projects/page.tsx", "SharedProjectsCard"],
  ["starting several projects", "src/app/(app)/projects/page.tsx", "StartMyDay"],
  ["what happened while you were away", "src/components/inbox/MorningBrief.tsx", "AwayReturnCard"],
  ["missing AI tools", "src/components/redesign/compute/ComputeMachineCard.tsx", "MissingAiTools"],
] as const) {
  assert.match(read(file), new RegExp(`<${mounted}\\b`), `${what}: ${file}`);
}

// 3. Old links, already on phones and in mail, open what they named.
assert.equal(oldInboxLinkTarget({}), null, "a plain visit stays");
assert.equal(oldInboxLinkTarget({ utm_source: "mail" }), null);
assert.equal(oldInboxLinkTarget({ focus: "Lake Bakery" }), "/projects?project=Lake%20Bakery");
assert.equal(oldInboxLinkTarget({ project: "bakery" }), "/projects?project=bakery");
assert.equal(
  oldInboxLinkTarget({ focus: "bakery~1a2b3c4d" }),
  "/terminal?tab=bakery~1a2b3c4d",
  "a second session of a project is that session",
);
assert.equal(oldInboxLinkTarget({ focus: ["bakery", "other"] }), "/projects?project=bakery");
assert.equal(oldInboxLinkTarget({ prompt: "next_best" }), "/prompts?template=next_best");
assert.match(
  read("src/app/(app)/prompts/page.tsx"),
  /t\.id === named \|\| t\.agentKey === named/,
  "and Prompts opens the one the address names",
);
// A name can never become an address of its own.
assert.equal(
  oldInboxLinkTarget({ focus: "//evil.example" }),
  "/projects?project=%2F%2Fevil.example",
);

console.log("inbox-page-one-list: all checks passed");
