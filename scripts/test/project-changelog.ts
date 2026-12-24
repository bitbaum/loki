// A project's changelog (lib/project-changelog; redesign PRD 9C.3, R9.1):
// from commits, successful runs and reports, never typed. Pure.
import assert from "node:assert/strict";
import {
  changeAnchor,
  changeHeadline,
  commitAiTool,
  projectChangelog,
} from "../../src/lib/project-changelog";

const toolWords = [
  { word: /claude/i, name: "Claude Code" },
  { word: /codex/i, name: "Codex" },
];
const aiToolNames = { claude: "Claude Code", grok: "Grok" };
const day = (d: number, h = 12) =>
  Date.parse(`2026-12-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00Z`);

assert.equal(
  changeHeadline(
    "[R5.2][R5.8] feat(prd): start a session for an item from the page (#1801)\n\nbody",
  ),
  "Start a session for an item from the page",
);
assert.equal(changeHeadline("fix: the badge is one number"), "The badge is one number");
assert.equal(changeHeadline("Merge main"), "Merge main");
assert.equal(changeHeadline("\n\n"), "");

assert.equal(
  commitAiTool("x\n\nCo-Authored-By: Claude <noreply@anthropic.com>", toolWords),
  "Claude Code",
);
assert.equal(commitAiTool("x\n\nCo-authored-by: A Person <a@b.c>", toolWords), null);
assert.equal(
  commitAiTool("claude wrote this, says the subject", toolWords),
  null,
  "only a co-author line counts",
);

// The pull request and the plan items stay with the line, out of its words.
const linked = projectChangelog({
  commits: [{ sha: "c", message: "[R5.2] feat: start a session (#1801)", atMs: day(11) }],
  runs: [],
  reports: [],
  aiToolNames,
  toolWords,
}).entries[0]!;
assert.equal(linked.pr, 1801);
assert.deepEqual(linked.items, ["R5.2"]);
assert.equal(changeAnchor(1801), "change-1801");

const log = projectChangelog({
  commits: [
    {
      sha: "a1",
      message: "feat(inbox): one count\n\nCo-Authored-By: Claude <x@y.z>",
      atMs: day(10, 9),
    },
    { sha: "a2", message: "chore: bump", atMs: day(8) },
    { sha: "bad", message: "", atMs: day(9) },
  ],
  runs: [
    {
      id: "r1",
      adapter: "grok",
      outcome: "success",
      finishedAt: new Date(day(10, 15)),
      done: "Added the Site tab.\nMore detail.",
    },
    {
      id: "r2",
      adapter: "claude",
      outcome: "timeout",
      finishedAt: new Date(day(10, 16)),
      done: "Half of it",
    },
    { id: "r3", adapter: "claude", outcome: "success", finishedAt: new Date(day(9)), done: "" },
    {
      id: "r4",
      adapter: "hermes",
      outcome: "success",
      finishedAt: new Date(day(7)),
      done: "Wrote the docs",
    },
  ],
  reports: [
    { date: "2026-12-10T15:05:00Z", done: "Added the site tab" }, // the run's own hand-off: one entry
    { date: "2026-12-06T10:00:00Z", done: "Set up the repository" },
    { date: "last week", done: "No date that can be read" },
  ],
  aiToolNames,
  toolWords,
});
assert.deepEqual(
  log.entries.map((e) => [e.source, e.text, e.by]),
  [
    ["run", "Added the Site tab.", "Grok"],
    ["commit", "One count", "Claude Code"],
    ["commit", "Bump", null], // no co-author line: nothing is said about who wrote it
    ["run", "Wrote the docs", null], // an AI tool with no known name is not guessed
    ["report", "Set up the repository", null],
  ],
);
// A failed run, a run that said nothing and an undated report are not in it.
assert.ok(!log.entries.some((e) => /Half of it|No date/.test(e.text)));
assert.equal(log.entries[0]!.runId, "r1");
assert.equal(log.more, 0);

// More than the list shows: the rest is counted, newest kept.
const many = projectChangelog({
  commits: Array.from({ length: 12 }, (_, i) => ({
    sha: `s${i}`,
    message: `feat: change ${i}`,
    atMs: day(1) + i * 60_000,
  })),
  runs: [],
  reports: [],
  aiToolNames,
  toolWords,
});
assert.equal(many.entries.length, 8);
assert.equal(many.entries[0]!.text, "Change 11");
assert.equal(many.more, 4);
// Nothing recorded: an empty changelog, not an invented line.
assert.deepEqual(
  projectChangelog({ commits: null, runs: [], reports: [], aiToolNames, toolWords }),
  { entries: [], more: 0 },
);
console.log("project-changelog: ok");
