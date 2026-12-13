/**
 * Terminal right-rail commentary — phase, stall, next action — derived from
 * the same work-phase + run_events hop Watch uses. Not a log dump.
 */
import { looksLikeAgentCapacityIssue } from "@/lib/agent-resolution";
import { FEEDBACK_WORK_PHASE, type FeedbackWorkView } from "@/lib/feedback/work-phase";
import { SESSION_STATE_LABEL, sessionStateOf } from "@/lib/execution-status";

export type TerminalRunView = {
  runId: string;
  projectKey: string;
  phase: string;
  label: string;
  stepSummary: string;
  nextAction: string;
  stalled: boolean;
  diagnostic: string | null;
  terminalReady: boolean;
  lastProgressAt: string | null;
  /**
   * This run died on a capacity wall, so the rail offers the provider chooser.
   *
   * The list of WHICH providers is no longer computed here. It used to be —
   * every alternative in config order, unfiltered — and the rail rendered it
   * verbatim, offering agents the connected builder had never installed. The
   * ranking now lives in one place (`/api/providers` over
   * `src/lib/provider-switch.ts`) and is shared with Feedback and Control, so
   * this flag says only whether to ask it.
   */
  quotaDeath: boolean;
};

export type TerminalRunPresentation = Pick<TerminalRunView, "label" | "stepSummary" | "nextAction">;

/** What the terminal knows about its own byte stream. Mirrors
 *  TerminalView's onLive states; `idle` means no session is selected. */
export type TerminalPtyState = "live" | "connecting" | "stalled" | "idle";

export const SESSION_LOST_LABEL = "Not responding";

/** Under a live session whose project has a task waiting behind it. */
export const LIVE_WHILE_QUEUED_SUMMARY =
  "This session is open. The next task for this project starts when the current one is done.";

/** A durable run row can outlive its PTY (runner restart, crash, or manual
 * stop). The terminal knows whether bytes can actually flow, so it must not
 * repeat the run ledger's old "Working / generating" claim when the session
 * has stopped answering.
 *
 * "Connecting" is NOT that. This used to take a boolean, and every state but
 * "live" read as gone — so opening Terminal on a phone (where the Loki sheet
 * opened on top of the session) announced "Session ended — its agent terminal
 * is gone" for the seconds it took to attach, over a session that was
 * running fine (operator, 2026-10-07). Until the stream has had its chance,
 * the ledger's word stands. */
export function presentTerminalRun(
  view: TerminalRunView,
  pty: TerminalPtyState,
): TerminalRunPresentation {
  // The run ledger says "queued" while this tab's session is on the screen
  // and answering: the panel read "Queued for a runner" under "Cloud runner
  // online" beside a live agent (owner, 2026-12-05). The ledger's row is the
  // project's NEXT task; the session in this tab is open. One status model
  // (lib/execution-status sessionStateOf): queued is impossible while live.
  if (pty === "live" && view.phase === FEEDBACK_WORK_PHASE.QUEUED) {
    const { state } = sessionStateOf({ live: true, run: null });
    return {
      label: SESSION_STATE_LABEL[state],
      stepSummary: LIVE_WHILE_QUEUED_SUMMARY,
      nextAction: LIVE_WHILE_QUEUED_SUMMARY,
    };
  }
  if (pty !== "stalled" || view.phase !== FEEDBACK_WORK_PHASE.WORKING) {
    return view;
  }
  return {
    label: SESSION_LOST_LABEL,
    stepSummary: "The agent's screen stopped answering",
    nextAction:
      "Usually the runner restarting — it reconnects by itself. If it stays like this, open the project and send the task again.",
  };
}

/** Did this run die because the agent ran out of capacity? */
export function isQuotaDeath(input: {
  diagnostic?: string | null;
  error?: string | null;
}): boolean {
  const text = [input.diagnostic, input.error].filter(Boolean).join(" ");
  return !!text && looksLikeAgentCapacityIssue(text);
}

/** What a working run's "next action" says when there is nothing to do but
 *  watch. Named so the rail can recognise it and not print it. */
export const WORKING_NEXT_ACTION =
  "Agent is generating. Inject to steer this session, or Ask Loki about the run.";

/** Step summaries that only restate the badge ("Working · 2 min"). */
const RESTATES_BADGE = new Set(["Agent is generating", "Agent is working"]);

/**
 * The lines the rail prints under its badge — only the ones that add
 * something. A working run used to read "Working · 2 min" / "Agent is working"
 * / "Agent is generating. Inject to steer…": one fact three times, above the
 * actual content (operator, 2026-10-05). The composer under the rail already
 * offers Ask and Inject, so the sentence telling you so is dropped too.
 */
export function railStatusLines(p: TerminalRunPresentation): {
  summary: string | null;
  next: string | null;
} {
  const summary =
    RESTATES_BADGE.has(p.stepSummary) || p.stepSummary === p.label ? null : p.stepSummary;
  const next =
    p.nextAction === WORKING_NEXT_ACTION ||
    p.nextAction === p.label ||
    p.nextAction === p.stepSummary
      ? null
      : p.nextAction;
  return { summary, next };
}

export function nextActionForWork(work: FeedbackWorkView, quotaDeath = false): string {
  // Deliberately does not name the alternatives. It used to list all five, and
  // that sentence went stale the moment the chooser started filtering to the
  // ones actually installed — the prose promised Cursor while the button below
  // it said Cursor was not installed.
  if (quotaDeath) return "Quota empty — switch to an AI tool that still has some.";
  if (work.queueReason) return work.queueReason;
  if (work.detail) return work.detail;
  if (work.phase === FEEDBACK_WORK_PHASE.WORKING) return WORKING_NEXT_ACTION;
  if (work.phase === FEEDBACK_WORK_PHASE.QUEUED) {
    return work.stepSummary ?? "Queued. It starts by itself.";
  }
  return work.label;
}

/** One readable sentence from a free-text handoff line, never a wall. */
function clip(text: string | null | undefined, max = 200): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2)).trimEnd()}…`;
}

/** Badge for a session whose agent has handed the wheel back. */
export const AWAITING_YOU_LABEL = "Your turn";

export function buildTerminalRunView(input: {
  runId: string;
  projectKey: string;
  work: FeedbackWorkView;
  lastProgressAt?: string | null;
  error?: string | null;
  /**
   * The agent's own handoff, written after this run started, says it is
   * blocked on the operator (session-state.ts isAwaitingUser) — with its
   * `next:` line when it wrote one. Null when it says no such thing.
   */
  awaitingYou?: { next: string | null } | null;
}): TerminalRunView {
  const quotaDeath = isQuotaDeath({ diagnostic: input.work.diagnostic, error: input.error });
  // Silence after output reads "Needs you · Open Terminal — or Retry" from the
  // run ledger alone. When the agent itself said it is done and waiting on a
  // decision, that is the wrong story twice over: the session is healthy (a
  // Retry re-runs finished work) and the person is already looking at the
  // terminal. Seen on Skif, 2026-10-09: "Agent went quiet … silent 1 h 16 min"
  // over a screen that ended "Next direction is yours".
  if (input.awaitingYou && input.work.phase === FEEDBACK_WORK_PHASE.STUCK && !quotaDeath) {
    return {
      runId: input.runId,
      projectKey: input.projectKey,
      phase: input.work.phase,
      label: AWAITING_YOU_LABEL,
      stepSummary: clip(input.awaitingYou.next) || "The agent finished and is waiting for you",
      nextAction: "Tell it what to do next below.",
      stalled: false,
      diagnostic: null,
      terminalReady: input.work.terminalReady === true,
      lastProgressAt: input.lastProgressAt ?? input.work.lastActivityAt ?? null,
      quotaDeath: false,
    };
  }
  return {
    runId: input.runId,
    projectKey: input.projectKey,
    phase: input.work.phase,
    label: input.work.label,
    stepSummary: input.work.stepSummary ?? input.work.label,
    nextAction: nextActionForWork(input.work, quotaDeath),
    stalled:
      input.work.phase === FEEDBACK_WORK_PHASE.STUCK ||
      input.work.phase === FEEDBACK_WORK_PHASE.FAILED,
    diagnostic: input.work.diagnostic ?? null,
    terminalReady: input.work.terminalReady === true,
    lastProgressAt: input.lastProgressAt ?? input.work.lastActivityAt ?? null,
    quotaDeath,
  };
}
