// What sessions say about a PRD build (src/lib/prd/sessions.ts): their words
// are shown as theirs, the items they name are linked, and a session's word
// never makes an item more than In progress.
// Run: npx tsx scripts/test/prd-sessions.ts
import assert from "node:assert/strict";
import { itemIdsIn, readSessions, type SessionStateRow } from "@/lib/prd/sessions";
import { statusOf, type PrdEvidence } from "@/lib/prd/status";
import type { PrdItem } from "@/lib/prd/parse";

const known = new Set(["R0.1", "R0.1a", "R1", "R1.1", "R2", "R5", "R5.2", "R12", "R12.3", "S0"]);

// ── Which items a text names ────────────────────────────────────────────────
assert.deepEqual(itemIdsIn("[R5] the PRD page, then R1.1 and R12.3.", known), [
  "R5",
  "R1.1",
  "R12.3",
]);
// R1 is not found inside R1.1 or R12, and an ID the PRD does not have is not an item.
assert.deepEqual(itemIdsIn("R1.1 and R12", known), ["R1.1", "R12"]);
assert.deepEqual(itemIdsIn("R99, PR12, XR5, R5x", known), []);
assert.deepEqual(itemIdsIn("R0.1a (Platform) and S0", known), ["R0.1a", "S0"]);
assert.deepEqual(itemIdsIn("R5. Next sentence. R2, R2 again", known), ["R5", "R2"]);
assert.deepEqual(itemIdsIn(null, known), []);

const row = (over: Partial<SessionStateRow>): SessionStateRow => ({
  tabName: "loki~1",
  agentRunning: false,
  sessionStatus: null,
  sessionDone: null,
  sessionNext: null,
  sessionCommit: null,
  sessionTests: null,
  sessionBlockReason: null,
  sessionUpdatedAt: "2026-12-10T16:08:00.000Z",
  currentPromptLabel: null,
  activeAgents: ["claude"],
  closedAt: null,
  ...over,
});

// ── A working session ───────────────────────────────────────────────────────
{
  const { sessions, reports } = readSessions(
    [
      row({
        agentRunning: true,
        sessionStatus: "working",
        sessionDone: "Built the PRD page (R5) and the flag registry (R1.1).",
        sessionNext: "R2 navigation, then R12.",
        sessionCommit: "8df1891d",
        sessionTests: "708 of 709",
      }),
    ],
    known,
  );
  assert.equal(reports.length, 1);
  assert.deepEqual(reports[0].claims, ["R5", "R1.1"]);
  // "Next" is a queue: only its first item is being worked on.
  assert.deepEqual(reports[0].workingOn, ["R2"]);
  assert.equal(reports[0].state, "working");
  assert.equal(reports[0].aiTool, "Claude Code");
  assert.equal(reports[0].commit, "8df1891d");
  assert.equal(
    reports[0].done,
    "Built the PRD page (R5) and the flag registry (R1.1).",
    "its words, unchanged",
  );
  assert.deepEqual(
    sessions.map((s) => [s.itemId, s.state, s.claimedDone]),
    [
      ["R5", "ended", true],
      ["R1.1", "ended", true],
      ["R2", "working", false],
    ],
  );

  // A session's word never makes an item more than In progress.
  const evidence: PrdEvidence = {
    pullRequests: [],
    sessions,
    walks: {},
    tests: {},
    isLive: () => null,
    batchBranch: "next",
  };
  const item = (id: string): PrdItem => ({
    id,
    alsoKnownAs: [],
    phase: "1",
    title: id,
    sections: [],
    mockups: null,
    tests: null,
    stop: null,
    body: null,
    order: 0,
    track: "build",
  });
  const claimed = statusOf(item("R5"), evidence);
  assert.equal(claimed.status, "not-started", "a claim with nothing merged does not count");
  assert.deepEqual(
    claimed.chips.map((c) => c.label),
    ["Claimed done by the session · not counted"],
  );
  assert.equal(statusOf(item("R2"), evidence).status, "in-progress");
  assert.equal(statusOf(item("R1"), evidence).status, "not-started");
}

// ── Held, ended, silent ─────────────────────────────────────────────────────
{
  const { sessions, reports } = readSessions(
    [row({ sessionNext: "R12", sessionBlockReason: "awaiting_user" })],
    known,
  );
  assert.equal(reports[0].state, "held");
  assert.equal(reports[0].heldReason, "it is waiting for an answer from you");
  assert.deepEqual(
    sessions.map((s) => [s.itemId, s.state, s.heldReason]),
    [["R12", "held", "it is waiting for an answer from you"]],
  );
}
{
  // A closed session works on nothing; what it claimed is still shown as a claim.
  const { sessions, reports } = readSessions(
    [row({ closedAt: "2026-12-10T16:09:00.000Z", sessionDone: "R5 done", sessionNext: "R2" })],
    known,
  );
  assert.equal(reports[0].state, "ended");
  assert.deepEqual(
    sessions.map((s) => [s.itemId, s.claimedDone]),
    [["R5", true]],
  );
}
// The task it was given wins over its "next" line.
{
  const { reports } = readSessions(
    [
      row({
        currentPromptLabel: "Build R12.3 and R1.1",
        sessionNext: "R2 then R5",
        sessionDone: "R1.1",
      }),
    ],
    known,
  );
  assert.deepEqual(reports[0].workingOn, ["R12.3"]);
}
// A session with no handoff that names nothing is not part of the build.
assert.deepEqual(readSessions([row({})], known), { sessions: [], reports: [] });
// The commit "none" is no commit; an unknown AI tool keeps its own name.
{
  const { reports } = readSessions(
    [row({ sessionDone: "notes", sessionCommit: "none", activeAgents: ["astra"] })],
    known,
  );
  assert.equal(reports[0].commit, null);
  assert.equal(reports[0].aiTool, "astra");
}
// The session that wrote last leads.
{
  const { reports } = readSessions(
    [
      row({ tabName: "old", sessionDone: "x", sessionUpdatedAt: "2026-12-10T10:00:00.000Z" }),
      row({
        tabName: "new",
        sessionDone: "y",
        sessionUpdatedAt: new Date("2026-12-10T16:00:00.000Z"),
      }),
      row({ tabName: "never", sessionDone: "z", sessionUpdatedAt: null }),
    ],
    known,
  );
  assert.deepEqual(
    reports.map((r) => r.tab),
    ["new", "old", "never"],
  );
}

console.log("prd-sessions: ok");
