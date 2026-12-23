/**
 * Terminal Loki rail: commentary from work-phase, not a log dump. Quota death is
 * now a FLAG here — which providers to offer, in what order, and whether each
 * can actually answer belongs to src/lib/provider-switch.ts and its own suite.
 *
 * Run: npx tsx scripts/test/terminal-run-view.ts
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import {
  AWAITING_YOU_LABEL,
  buildTerminalRunView,
  isQuotaDeath,
  nextActionForWork,
  presentTerminalRun,
  SESSION_LOST_LABEL,
  railStatusLines,
  WORKING_NEXT_ACTION,
} from "@/lib/terminal-run-view";
import { FEEDBACK_WORK_PHASE, WAITING_ON, type FeedbackWorkView } from "@/lib/feedback/work-phase";
import { fleetSurfaceHref } from "@/lib/fleet-context";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { QUOTA_ALTERNATIVE_AGENTS } from "@/config/quota-alternatives";
import {
  capacityFailureFromScreen,
  shouldReplacePtyAgent,
} from "../../desktop/src/main/pty-runtime";
import { AGENT_FALLBACK_ORDER } from "@/lib/agent-resolution";

let passed = 0;
const check = (label: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
};

const work = (over: Partial<FeedbackWorkView> = {}): FeedbackWorkView => ({
  phase: FEEDBACK_WORK_PHASE.WORKING,
  waitingOn: WAITING_ON.MACHINE,
  label: "Working · 2 min",
  detail: null,
  stepSummary: "Agent is working",
  ...over,
});

check("quota language on the diagnostic is quota death", () => {
  assert.equal(isQuotaDeath({ diagnostic: "Claude rate limit: out of tokens until reset" }), true);
  assert.equal(isQuotaDeath({ error: "insufficient quota" }), true);
});

check("silence is not quota death", () => {
  assert.equal(isQuotaDeath({ diagnostic: "Waiting for first output" }), false);
  assert.equal(isQuotaDeath({ diagnostic: null, error: null }), false);
});

check("a quota redraw is a blocker, not generation evidence", () => {
  assert.match(
    capacityFailureFromScreen("Weekly limit left: 0% · Grok 4.6", "grok") ?? "",
    /usage limit is exhausted/,
  );
  assert.equal(capacityFailureFromScreen("Thinking…", "grok"), null);
});

// 2026-09-25: a Skif brief asking the agent to adopt limitkit ("rate limit"
// routes) was NACKed as "usage limit exhausted" 14s in, while Claude was
// visibly working on it. The echo of our own prompt is not the CLI speaking.
const brief =
  "Adopt limitkit so sign-in has a rate limit, show the credit balance on the ops page, " +
  "and keep the context window small.";
check("the echoed prompt is not a quota wall", () => {
  const screen = [
    "\x1b[2m╭──────────────────────────────────────────╮\x1b[0m",
    "│ > Adopt limitkit so sign-in has a rate limit, show the credit │",
    "│ balance on the ops page, and keep the context window small.   │",
    "╰──────────────────────────────────────────╯",
    "● Reading the codebase before starting item 1.",
  ].join("\r\n");
  assert.equal(capacityFailureFromScreen(screen, "claude", brief), null);
  // Same screen without knowing the prompt: the old behaviour, a false wall.
  // This is what proves the prompt filter is doing the work.
  assert.notEqual(capacityFailureFromScreen(screen, "claude"), null);
});

check("a real wall after an echoed prompt still blocks", () => {
  const screen = [
    "│ > Adopt limitkit so sign-in has a rate limit, show the credit │",
    "\x1b[31m  ⎿  Claude usage limit reached. Your limit will reset at 9am.\x1b[0m",
  ].join("\n");
  assert.match(
    capacityFailureFromScreen(screen, "claude", brief) ?? "",
    /usage limit is exhausted/,
  );
});

check("Retry replaces a live PTY when the project provider changed", () => {
  assert.equal(shouldReplacePtyAgent("grok", "cursor"), true);
  assert.equal(shouldReplacePtyAgent("cursor", "cursor"), false);
  assert.equal(shouldReplacePtyAgent(null, "cursor"), false);
});

check("next action prefers the queue reason over a badge", () => {
  assert.equal(
    nextActionForWork(
      work({
        queueReason: "Cloud runner offline — open Loki Desktop",
        detail: "Retry",
      }),
    ),
    "Cloud runner offline — open Loki Desktop",
  );
});

check("quota death overrides the queue reason, without naming providers", () => {
  const line = nextActionForWork(work({ queueReason: "Retry" }), true);
  assert.match(line, /switch to an AI tool/i);
  // The rail's own chooser says WHICH — a sentence that named them went stale
  // the moment the chooser started filtering to what is installed.
  assert.doesNotMatch(line, /Claude Code|Codex|Cursor|Grok|Antigravity/);
});

check("the view is phase + next action, not an event trail", () => {
  const view = buildTerminalRunView({
    runId: "run-1",
    projectKey: "loki",
    work: work({
      phase: FEEDBACK_WORK_PHASE.STUCK,
      waitingOn: WAITING_ON.YOU,
      label: "Stalled",
      detail: "Retry or Watch",
      diagnostic: "rate limit: out of tokens",
      lastActivityAt: "2026-09-16T10:00:00.000Z",
    }),
    error: "rate limit",
  });
  assert.equal(view.runId, "run-1");
  assert.equal(view.stalled, true);
  assert.equal(view.quotaDeath, true);
  assert.equal("alternatives" in view, false, "the ranking belongs to /api/providers now");
  assert.match(view.nextAction, /switch to an AI tool/i);
  assert.equal("events" in view, false);
});

check("a disconnected terminal tells the watcher it will reconnect", () => {
  const view = buildTerminalRunView({
    runId: "run-stale",
    projectKey: "substrata",
    work: work(),
  });
  const lost = presentTerminalRun(view, "stalled");
  assert.equal(lost.label, SESSION_LOST_LABEL);
  assert.doesNotMatch(lost.label, /working|generating/i);
  assert.match(lost.nextAction, /reconnects by itself/i, "names the way forward");
  assert.equal(presentTerminalRun(view, "live").label, "Working · 2 min");
});

check("attaching to a session is not the session being gone", () => {
  // 2026-10-07: Terminal opened on a phone said "Session ended — its agent
  // terminal is gone" while it was still connecting to a healthy session.
  const view = buildTerminalRunView({ runId: "run-1", projectKey: "farmacia", work: work() });
  // A live session is never "queued": the ledger's queued row is the
  // project's next task, not this tab.
  const queuedView = {
    ...view,
    phase: "queued",
    label: "Queued",
    stepSummary: "Queued, starts by itself",
  };
  const liveQueued = presentTerminalRun(queuedView as typeof view, "live");
  assert.equal(liveQueued.label, "Open");
  assert.doesNotMatch(JSON.stringify(liveQueued), /Queued|runner/);
  assert.equal(presentTerminalRun(queuedView as typeof view, "connecting").label, "Queued");
  assert.equal(presentTerminalRun(view, "connecting").label, "Working · 2 min");
  assert.equal(presentTerminalRun(view, "idle").label, "Working · 2 min");
});

check("empty Terminal explains session location and project routing", () => {
  assert.match(EXECUTOR_COPY.terminal.cloudEmptyHint, /cloud runner/i);
  assert.match(EXECUTOR_COPY.terminal.thisComputerEmptyHint, /your computer/i);
  assert.match(EXECUTOR_COPY.terminal.cloudEmptyHint, /Runs on/i);
  assert.match(EXECUTOR_COPY.terminal.thisComputerEmptyHint, /Runs on/i);
  assert.doesNotMatch(
    `${EXECUTOR_COPY.terminal.cloudEmptyHint} ${EXECUTOR_COPY.terminal.thisComputerEmptyHint}`,
    /Kitty|Zellij/i,
  );
});

check("quota chooser is all coding agents, never Hermes", () => {
  // Membership, not sequence: the chooser's ORDER is now the operator's
  // preference (user_preferences.agent_order), and the list is derived from
  // AGENT_FALLBACK_ORDER so the two can never disagree about which agents exist.
  assert.deepEqual([...QUOTA_ALTERNATIVE_AGENTS.map((a) => a.id)].sort(), [
    "claude",
    "codex",
    "cursor",
    "gemini",
    "grok",
  ]);
  assert.deepEqual(
    QUOTA_ALTERNATIVE_AGENTS.map((a) => a.id),
    [...AGENT_FALLBACK_ORDER],
    "derived from the fallback order, not a second hand-written list",
  );
  assert.equal(QUOTA_ALTERNATIVE_AGENTS.find((a) => a.id === "gemini")?.label, "Antigravity");
  assert.equal(QUOTA_ALTERNATIVE_AGENTS.find((a) => a.id === "claude")?.label, "Claude Code");
  assert.equal(
    QUOTA_ALTERNATIVE_AGENTS.some((a) => a.id === "hermes" || a.label === "Hermes"),
    false,
  );
});

check("Watch and Terminal share the run id in the deep link", () => {
  const href = fleetSurfaceHref(
    "terminal",
    "Loki",
    undefined,
    "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  );
  assert.equal(href, "/terminal?project=Loki&run=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  const withSource = fleetSurfaceHref(
    "terminal",
    "Loki",
    "cloud",
    "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  );
  assert.equal(
    withSource,
    "/terminal?project=Loki&source=cloud&run=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  );
});

check("a working run says it once — the badge — not three times", () => {
  const lines = railStatusLines({
    label: "Working · 2 min",
    stepSummary: "Agent is working",
    nextAction: WORKING_NEXT_ACTION,
  });
  assert.deepEqual(lines, { summary: null, next: null });
});

check("a line that adds something is kept", () => {
  const lines = railStatusLines({
    label: "Stuck",
    stepSummary: "Agent blocked — needs input",
    nextAction: "Answer the permission prompt in the terminal.",
  });
  assert.equal(lines.summary, "Agent blocked — needs input");
  assert.equal(lines.next, "Answer the permission prompt in the terminal.");
});

check("a next action equal to the summary is not printed twice", () => {
  const lines = railStatusLines({
    label: "Queued",
    stepSummary: "Queued. It starts by itself.",
    nextAction: "Queued. It starts by itself.",
  });
  assert.equal(lines.summary, "Queued. It starts by itself.");
  assert.equal(lines.next, null);
});

check("an agent that handed back the wheel reads as your turn, not as gone quiet", () => {
  // Skif, 2026-10-09: "Agent went quiet · Open Terminal — or Retry" over a
  // screen that ended "Next direction is yours". Retry would re-run done work.
  const quiet = work({
    phase: FEEDBACK_WORK_PHASE.STUCK,
    waitingOn: WAITING_ON.YOU,
    label: "Needs you",
    detail: "Open Terminal — or Retry",
    stepSummary: "Agent went quiet",
    diagnostic: "Worked 5 h 30 min, silent 1 h 16 min",
  });
  const view = buildTerminalRunView({
    runId: "r",
    projectKey: "Skif",
    work: quiet,
    awaitingYou: { next: "Real-device QA of the phone layouts, or limit vitest parallelism" },
  });
  assert.equal(view.label, AWAITING_YOU_LABEL);
  assert.equal(view.stalled, false, "a finished agent is not a stalled one");
  assert.match(view.stepSummary, /Real-device QA/, "the agent's own next line is the summary");
  assert.doesNotMatch(view.nextAction, /Retry/);

  const noHandoff = buildTerminalRunView({ runId: "r", projectKey: "Skif", work: quiet });
  assert.equal(noHandoff.label, "Needs you", "without the agent's word, silence keeps its reading");
});

console.log(`\n${passed} checks passed`);
