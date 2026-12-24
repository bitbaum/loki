/**
 * A resumed session keeps the name the person gave it, its folder is the one
 * of the machine it ran on, and an ended session is told once.
 *
 * Run: npx tsx scripts/test/session-resume-names.ts
 */
import assert from "node:assert/strict";
import {
  endsToldAlready,
  resumeAfterEndPrompt,
  taskNotResumeWords,
  type SessionEnd,
} from "@/lib/session-end";
import { resumeAfterStopPrompt } from "@/lib/agent-execution/box-watch";
import { healBrief } from "@/lib/session-heal";
import { composeFeedbackFixPrompt } from "@/lib/feedback/compose-dispatch";
import { sessionTitleFor } from "@/lib/session-model";
import {
  earlierFolderLine,
  earlierSessionStatus,
  spokenSessionName,
} from "@/lib/session-list-display";
import { projectFoldersByMachine, runFolderOn } from "@/lib/project-folders";
import { buildSessionIndex } from "@/lib/session-index";

const now = Date.parse("2026-12-24T10:00:00Z");
const end: SessionEnd = {
  tab: "loki~1a2b3c4d",
  why: "crash",
  at: new Date(now - 60_000).toISOString(),
  unexpected: true,
  exitCode: 137,
  folder: "/home/ubuntu/.loki/worktrees/loki-1a2b3c4d/1a2b3c4d",
  provider: "claude",
  task: "Fix the bell on the phone",
};

// What Loki writes to a session it reopens is never the session's name.
const prompt = resumeAfterEndPrompt(end);
assert.equal(taskNotResumeWords(prompt), "Fix the bell on the phone");
assert.equal(sessionTitleFor({ request: prompt }), "Fix the bell on the phone");
assert.equal(sessionTitleFor({ request: resumeAfterStopPrompt("over-memory", "/x/y") }), undefined);
assert.equal(
  sessionTitleFor({ title: prompt, request: "Fix the bell" }),
  "Fix the bell on the phone",
);
// A report from a site: what it asks for, never what Loki tells the agent.
const report = composeFeedbackFixPrompt(
  {
    suggestion: "Make the menu readable on my phone",
    source: "owner",
    duplicateCount: 1,
  } as Parameters<typeof composeFeedbackFixPrompt>[0],
  "loki",
);
assert.equal(sessionTitleFor({ request: report }), "Make the menu readable on my phone");
// Resumed twice, from before names were kept apart: still the first request.
assert.equal(
  taskNotResumeWords(resumeAfterEndPrompt({ ...end, task: prompt })),
  "Fix the bell on the phone",
);
assert.equal(
  taskNotResumeWords(healBrief(end, { lastCommit: null, uncommitted: [] })),
  "Fix the bell on the phone",
);
// A person's own words stay as they are, whatever they start with.
assert.equal(
  taskNotResumeWords("The session ended page is empty"),
  "The session ended page is empty",
);

// A name in a notice: the project and the task, never the session's key.
assert.equal(spokenSessionName("loki~1a2b3c4d", end.task), "Loki · Fix the bell on the phone");
assert.equal(spokenSessionName("loki~1a2b3c4d", prompt), "Loki · Fix the bell on the phone");
assert.equal(spokenSessionName("loki~1a2b3c4d"), "Loki");

// A short path keeps the slash it starts with.
assert.equal(earlierFolderLine("/home/ubuntu"), "/home/ubuntu");
assert.equal(earlierFolderLine("/home/ubuntu/dev/causius"), "…/dev/causius");

// One stored path, one machine.
const git = "https://github.com/bitbaum/heidi";
const folders = projectFoldersByMachine([
  { name: "Heidi", slug: "heidi", dirPath: "/home/g/dev/heidi", gitUrl: git },
  { name: "Notes", slug: "notes", dirPath: "/home/g/dev/notes", gitUrl: null },
]);
assert.equal(folders.local.heidi, "/home/g/dev/heidi");
assert.match(folders.cloud.heidi!, /\/dev\/heidi$/);
assert.equal(folders.cloud.notes, undefined, "it exists on that computer only");
assert.equal(
  runFolderOn("cloud", "Heidi", "/home/g/dev/heidi", folders),
  folders.cloud.heidi === "/home/g/dev/heidi" ? "/home/g/dev/heidi" : folders.cloud.heidi,
);
assert.equal(runFolderOn("local", "Heidi", "/home/g/dev/heidi", folders), "/home/g/dev/heidi");
assert.equal(runFolderOn("cloud", "Heidi", "/srv/other", folders), "/srv/other");

// The machine that wrote the end down is the machine it ran on.
const [row] = buildSessionIndex({
  now,
  snapshots: [
    {
      channel: "local",
      observedAt: new Date(now - 5_000),
      openTabs: [],
      panes: [],
      ended: [{ ...end, folder: "/home/g/dev/loki" }],
    },
  ],
  runs: [
    {
      id: "r1",
      projectKey: "loki",
      adapter: "claude",
      startedAt: new Date(now - 600_000),
      finishedAt: null,
      outcome: null,
      sessionTab: end.tab,
      channel: null,
      model: null,
      title: null,
      error: null,
      delivered: true,
      folder: "/home/ubuntu/dev/loki",
      lastProgressAt: null,
    },
  ],
});
assert.equal(row?.machine, "local");
assert.equal(row?.id, `local:${end.tab}`);
assert.equal(row?.folder, "/home/g/dev/loki");

// Put away once, it stays away; the next stop of the same session is news.
const later = { ...end, at: new Date(now).toISOString() };
const told = endsToldAlready([end, later], [{ tab: "Loki~1a2b3c4d", at: end.at }, null]);
assert.ok(told.has(end));
assert.ok(!told.has(later));

// A machine that stopped answering: what was open on it is still listed.
const seen = new Date(now - 60 * 60_000);
const [away] = buildSessionIndex({
  now,
  snapshots: [{ channel: "local", observedAt: seen, openTabs: ["heidi"], panes: [] }],
  runs: [],
});
assert.equal(away?.tab, "heidi");
assert.equal(away?.liveness, "ended_resumable");
assert.equal(away?.unreachableSince, seen.toISOString());
assert.match(
  earlierSessionStatus(away!, now).reason,
  /^Its computer has not answered since .*may still be open there\.$/,
);

console.log("session-resume-names: ok");
