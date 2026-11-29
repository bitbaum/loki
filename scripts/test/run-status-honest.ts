/**
 * A run's status is honest about whether an agent is there (lib/run-status).
 * Run: npx tsx scripts/test/run-status-honest.ts
 *
 * 2026-11-19: botsmann run 51bbcc27 read "Needs you — asking for permission to
 * run a tool" and loki run 3a5a7c2b "Needs you — no output for a while" while
 * the runner said "No running agent" for both; six sessions whose agents had
 * finished weeks before read "working" in /api/control/sessions. Working and
 * Needs you are for a run with a live agent. Everything else is Done or
 * Failed, with the reason and the next move.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_GONE_ACTION, reconcileRunStatus, runAgentAlive } from "@/lib/run-status";
import { canonicalStatus, type CanonicalStatus } from "@/lib/feedback/canonical-status";
import { deriveFeedbackWork, type FeedbackRunSnapshot } from "@/lib/feedback/work-phase";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { FIX_SHIP_STATE } from "@/lib/feedback/fix-shipping";
import { buildRunTrack, type RunTrackInput } from "@/lib/run-track";
import { alignLiveViewWithTrack, type DispatchLiveView } from "@/lib/dispatch-status";

let passed = 0;
const check = (label: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
};

const NOW = Date.parse("2026-11-19T13:46:00Z");
const DELIVERED = "2026-11-19T12:00:00Z";
const snap = (over: Partial<FeedbackRunSnapshot> = {}): FeedbackRunSnapshot => ({
  id: "51bbcc27-0000-4000-8000-000000000000",
  state: "running" as FeedbackRunSnapshot["state"],
  outcome: null,
  startedAt: new Date("2026-11-19T11:59:00Z"),
  finishedAt: null,
  deliveredAt: DELIVERED,
  lastProgressAt: "2026-11-19T12:10:00Z",
  error: null,
  ...over,
});
const statusOf = (s: FeedbackRunSnapshot, expectsChange = false): CanonicalStatus =>
  canonicalStatus(deriveFeedbackWork(FEEDBACK_STATUS.DISPATCHED, s, NOW), { expectsChange });
const runner = (openTabs: string[], at = "2026-11-19T13:44:00Z") => ({
  openTabs,
  observedAt: new Date(at),
});

// ── is an agent there ────────────────────────────────────────────────────
check("a fresh runner report after delivery without the tab: the agent is gone", () => {
  assert.equal(
    runAgentAlive({
      tab: "botsmann",
      deliveredAt: DELIVERED,
      runner: runner(["loki"]),
      fresh: true,
    }),
    false,
  );
});
check("the tab is matched the way Control matches it (case, punctuation)", () => {
  assert.equal(
    runAgentAlive({
      tab: "revamp-it",
      deliveredAt: DELIVERED,
      runner: runner(["RevampIt"]),
      fresh: true,
    }),
    true,
  );
});
check("a stale report, or one from before the prompt landed, cannot tell", () => {
  assert.equal(
    runAgentAlive({ tab: "botsmann", deliveredAt: DELIVERED, runner: runner([]), fresh: false }),
    null,
  );
  assert.equal(
    runAgentAlive({
      tab: "botsmann",
      deliveredAt: DELIVERED,
      runner: runner([], "2026-11-19T12:00:10Z"),
      fresh: true,
    }),
    null,
  );
  assert.equal(
    runAgentAlive({ tab: "botsmann", deliveredAt: null, runner: runner([]), fresh: true }),
    null,
  );
});
check("the runner saying the agent process ended is enough", () => {
  assert.equal(
    runAgentAlive({
      tab: "loki",
      deliveredAt: DELIVERED,
      blocked: "exited",
      runner: null,
      fresh: false,
    }),
    false,
  );
});

// ── an open run ──────────────────────────────────────────────────────────
check("the incident, botsmann: asking for permission, no agent → Failed with Retry", () => {
  const raw = statusOf(snap({ blocked: "permission", blockedQuestion: null }));
  assert.equal(raw.state, "needs_you", "precondition: the mapper alone says Needs you");
  const got = reconcileRunStatus(raw, { finished: false, finishedWell: false, agentAlive: false });
  assert.equal(got.state, "failed");
  assert.equal(got.label, "Failed");
  assert.equal(got.cause, "agent_gone");
  assert.ok(got.reason && /exited without answering/.test(got.reason), String(got.reason));
  assert.equal(got.nextAction.kind, "retry");
  assert.equal(got.nextAction.label, AGENT_GONE_ACTION);
});
check("the incident, loki: no output for a while, no agent → Failed", () => {
  const raw = statusOf(snap({ lastProgressAt: "2026-11-19T12:05:00Z" }));
  assert.equal(raw.state, "needs_you");
  assert.equal(
    reconcileRunStatus(raw, { finished: false, finishedWell: false, agentAlive: false }).state,
    "failed",
  );
});
check("Working or Starting with no agent is Failed too", () => {
  const working = statusOf(snap({ lastProgressAt: "2026-11-19T13:45:30Z", injectVerified: true }));
  const starting = statusOf(snap({ lastProgressAt: "2026-11-19T13:45:30Z" }));
  assert.equal(working.state, "working");
  assert.equal(starting.state, "starting");
  for (const raw of [working, starting])
    assert.equal(
      reconcileRunStatus(raw, { finished: false, finishedWell: false, agentAlive: false }).state,
      "failed",
    );
});
check("an agent that is there keeps its status; unknown changes nothing", () => {
  const raw = statusOf(snap({ blocked: "permission" }));
  for (const agentAlive of [true, null])
    assert.deepEqual(
      reconcileRunStatus(raw, { finished: false, finishedWell: false, agentAlive }),
      raw,
    );
});
check("Queued claims nothing runs, so it stays Queued", () => {
  const raw = statusOf(snap({ deliveredAt: null, lastProgressAt: null, startedAt: new Date(NOW) }));
  assert.equal(raw.state, "queued");
  assert.equal(
    reconcileRunStatus(raw, { finished: false, finishedWell: false, agentAlive: false }).state,
    "queued",
  );
});

// ── a finished run ───────────────────────────────────────────────────────
const closed = (over: Partial<FeedbackRunSnapshot> = {}) =>
  snap({
    state: "done" as FeedbackRunSnapshot["state"],
    outcome: "success",
    finishedAt: new Date("2026-11-08T10:00:00Z"),
    ...over,
  });
check("the incident, six sessions: finished weeks ago, no ledger → Done, not Working", () => {
  const raw = statusOf(closed());
  assert.equal(raw.state, "working", "precondition: looking up the result reads Working");
  const got = reconcileRunStatus(raw, { finished: true, finishedWell: true, agentAlive: null });
  assert.equal(got.state, "done");
  assert.equal(got.label, "Done");
  assert.ok(got.reason, "a reason is given");
});
check("finished with its pull request open: Done, and the next move is still the PR", () => {
  const raw = statusOf(
    closed({
      fix: {
        state: FIX_SHIP_STATE.PR_OPEN,
        pr: { number: 1747, url: "https://github.com/bitbaum/loki/pull/1747", title: "x" },
        checkedAt: "2026-11-19T10:00:00Z",
      },
    }),
  );
  assert.equal(raw.state, "working");
  const got = reconcileRunStatus(raw, { finished: true, finishedWell: true, agentAlive: null });
  assert.equal(got.state, "done");
  assert.equal(got.cause, "pr_open");
  assert.equal(got.nextAction.kind, raw.nextAction.kind);
});
check("finished and nothing shipped where a change was owed: Failed, not Needs you", () => {
  const raw = statusOf(
    closed({ fix: { state: FIX_SHIP_STATE.NO_EVIDENCE, checkedAt: "2026-11-19T10:00:00Z" } }),
    true,
  );
  assert.equal(raw.state, "needs_you");
  assert.equal(
    reconcileRunStatus(raw, { finished: true, finishedWell: true, agentAlive: null }).state,
    "failed",
  );
});
check("a run that ended badly is Failed whatever the mapper read", () => {
  const raw = statusOf(closed({ outcome: "success" }));
  assert.equal(
    reconcileRunStatus(raw, { finished: true, finishedWell: false, agentAlive: null }).state,
    "failed",
  );
});
check("Done and Failed are left alone", () => {
  const raw = statusOf(
    closed({ state: "error" as FeedbackRunSnapshot["state"], outcome: "error" }),
  );
  assert.equal(raw.state, "failed");
  assert.deepEqual(
    reconcileRunStatus(raw, { finished: true, finishedWell: false, agentAlive: null }),
    raw,
  );
});

// ── the track and the run page say the same ──────────────────────────────
const open: RunTrackInput = {
  eventKinds: ["dispatched", "claimed", "submitted", "generating", "blocked"],
  eventTimes: {
    dispatched: "2026-11-19T11:59:00Z",
    claimed: "2026-11-19T11:59:20Z",
    submitted: DELIVERED,
    generating: "2026-11-19T12:00:30Z",
    blocked: "2026-11-19T12:10:00Z",
  },
  run: { startedAt: "2026-11-19T11:59:00Z", finishedAt: null, outcome: null },
  askedAt: "2026-11-19T11:59:00Z",
  phase: "stuck",
  stalled: false,
  lastProgressAt: "2026-11-19T12:10:00Z",
  needsYou: "It is asking: permission to run a tool",
  builderLabel: "the cloud runner",
  evidence: null,
  fix: null,
  liveUrl: null,
  providerLabel: "Claude Code",
  failure: null,
};
check("with an agent, the track says it needs you", () => {
  assert.equal(buildRunTrack(open).live, "needs_you");
});
check("with the agent gone, the track has no live status and says it stopped", () => {
  const t = buildRunTrack({ ...open, agentGone: "The agent is no longer running." });
  assert.equal(t.live, null);
  const work = t.stages.find((s) => s.id === "working")!;
  assert.equal(work.state, "failed");
  assert.match(t.summary, /stopped without answering/);
});
check("the run route's word is the run's status: Failed, never Needs you", () => {
  const view: DispatchLiveView = {
    status: "delivered",
    label: "Delivered",
    detail: null,
    tone: "neutral",
    terminal: false,
  };
  const track = buildRunTrack(open);
  const status = reconcileRunStatus(statusOf(snap({ blocked: "permission" })), {
    finished: false,
    finishedWell: false,
    agentAlive: false,
  });
  const got = alignLiveViewWithTrack(view, track, null, status);
  assert.equal(got.status, "failed");
  assert.equal(got.terminal, true);
  assert.equal(got.tone, "negative");
  // With a live agent the track still decides.
  assert.equal(
    alignLiveViewWithTrack(view, track, null, statusOf(snap({ blocked: "permission" }))).status,
    "needs_you",
  );
});

// ── one status everywhere ────────────────────────────────────────────────
check("every surface reads the reconciled status from the one loader", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  const loader = read("src/lib/run-track-load.ts");
  assert.match(loader, /canonical: reconcileRunStatus\(/, "loader reconciles");
  assert.match(loader, /agentGone: agentGone \? AGENT_GONE_REASON : null/, "track hears it");
  assert.match(read("src/lib/session-reads.ts"), /state: loaded\.canonical\.state/, "sessions");
  assert.match(read("src/app/api/projects/[id]/watch/route.ts"), /canonical/, "watch");
  for (const route of [
    "src/app/api/orchestration/runs/[id]/route.ts",
    "src/app/api/control/commands/[id]/route.ts",
  ])
    assert.match(read(route), /loaded\?\.canonical,?\s*\)/, `${route} passes the status`);
});

console.log(`\nrun-status-honest: ${passed} passed`);
