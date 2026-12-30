/**
 * One row for a session wherever it is listed (R103), and what stays in view
 * above the closed "Earlier" list (R36).
 *
 * Run: npx tsx scripts/test/session-row.ts
 */
import assert from "node:assert/strict";
import type { SessionIndexRow } from "../../src/lib/session-index-load";
import { sessionRowWords } from "../../src/lib/session-row";
import {
  earlierForProject,
  earlierParts,
  sessionPlaceLine,
} from "../../src/lib/session-list-display";
import { sessionToolLine } from "../../src/lib/session-place";
import { startProject } from "../../src/lib/terminal-project-selection";
import { startingRow } from "../../src/components/terminal/starting-row";

const NOW = Date.parse("2026-12-22T12:20:00.000Z");
const row = (over: Partial<SessionIndexRow>): SessionIndexRow => ({
  ...startingRow("cloud", "shop"),
  id: "cloud:shop",
  provider: "codex",
  model: "gpt-5.2",
  effort: "medium",
  branch: "fix/checkout",
  state: "working",
  ...over,
});

// Open: tool, model, effort, state, branch, in that order.
assert.deepEqual(sessionRowWords(row({}), "UTC", NOW), {
  meta: `${sessionToolLine({ provider: "codex", model: "gpt-5.2", effort: "medium" })} · Working · fix/checkout`,
  note: null,
});
// What nobody reported is said to be unknown, never filled in.
assert.match(sessionRowWords(row({ model: null, effort: null })).meta, /model unknown · Working/);
assert.match(sessionRowWords(row({ provider: null, model: null })).meta, /^AI tool unknown · /);
// What it waits for, in the row itself.
for (const [reason, words] of [
  ["permission", "Waiting for your approval"],
  ["sign_in", "Needs G: complete sign-in"],
  ["dialog", "Needs G: respond to the dialog"],
  ["limit", "AI usage ran out"],
  ["question", "Asking you"],
] as const) {
  const said = sessionRowWords(row({ state: "waiting", waitingReason: reason }), "UTC", NOW);
  assert.ok(said.meta.includes(words), `${reason}: ${said.meta}`);
  assert.ok(said.note, `${reason} says what to do`);
}
assert.match(
  sessionRowWords(row({ state: "waiting", waitingReason: "sign_in", needsPin: true })).meta,
  /Needs G: enter the sign-in code/,
);
// A tab the index has not read yet is starting; its tool is not guessed.
assert.equal(sessionRowWords(startingRow("cloud", "shop")).meta, "Starting");

// Ended: why it ended. Its folder is no line of the row, but one tap away.
const ended = (id: string, project: string, at: string, unexpected = false) =>
  row({
    id,
    tab: id,
    projectKey: project,
    folder: `/home/x/dev/${project}`,
    liveness: "ended_resumable",
    lastActivityAt: at,
    ended: { tab: id, why: unexpected ? "runner-restart" : "closed", at, unexpected },
  });
const old = ended("a", "shop", "2026-12-10T10:00:00.000Z", true);
const surprise = ended("b", "notes", "2026-12-22T09:00:00.000Z", true);
const closed = ended("c", "shop~11112222", "2026-12-22T11:00:00.000Z");
assert.doesNotMatch(sessionRowWords(closed, "UTC", NOW).meta, /dev/);
assert.match(sessionRowWords({ ...closed, branch: "fix-till" }, "UTC", NOW).meta, /fix-till/);
assert.match(sessionPlaceLine(closed), /…\/dev\/shop/);
assert.match(sessionRowWords(closed, "UTC", NOW).note ?? "", /today 11:00/);

const all = [old, surprise, closed, row({})];
assert.deepEqual(
  earlierForProject(all, null).map((s) => s.id),
  ["c", "b", "a"],
);
assert.deepEqual(
  earlierForProject(all, "Shop").map((s) => s.id),
  ["c", "a"],
  "a project's extra sessions are its own",
);
const parts = earlierParts(earlierForProject(all, null), NOW);
assert.deepEqual(
  parts.attention.map((s) => s.id),
  ["b"],
  "only a recent surprise stays in view",
);
assert.deepEqual(
  parts.rest.map((s) => s.id),
  ["c", "a"],
);

const startable = [{ name: "notes" }, { name: "Shop" }];
assert.equal(startProject({ startable, wanted: [null, "gone", "shop"] })?.name, "Shop");
assert.equal(startProject({ startable, wanted: [null] })?.name, "notes");
assert.equal(startProject({ startable: [], wanted: ["shop"] }), null);

console.log("session-row: ok");
