/**
 * Terminal right-rail commentary — phase, stall, next action — derived from
 * the same work-phase + run_events hop Watch uses. Not a log dump.
 *
 * When the agent finished, also carries the fix ledger's artifacts (PR, diff,
 * CI, deploy, live preview) so the captain does not have to read scrollback
 * or leave for GitHub to see what changed.
 */
import { looksLikeAgentCapacityIssue } from "@/lib/agent-resolution";
import { FEEDBACK_WORK_PHASE, type FeedbackWorkView } from "@/lib/feedback/work-phase";
import {
  buildRunOutcomeArtifacts,
  type RunOutcomeArtifacts,
} from "@/lib/run-outcome-artifacts";
import type { FixShipping } from "@/lib/feedback/fix-shipping";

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
  /** Finished-run shipping artifacts — null while still working or no ledger. */
  outcome?: RunOutcomeArtifacts | null;
};

export type TerminalRunPresentation = Pick<TerminalRunView, "label" | "stepSummary" | "nextAction">;

/** A durable run row can outlive its PTY (runner restart, crash, or manual
 * stop). The terminal knows whether bytes can actually flow, so it must not
 * repeat the run ledger's old “Working / generating” claim when no session is
 * attached. */
export function presentTerminalRun(
  view: TerminalRunView,
  ptyLive: boolean,
): TerminalRunPresentation {
  if (ptyLive || view.phase !== FEEDBACK_WORK_PHASE.WORKING) {
    return view;
  }
  return {
    label: "Session ended",
    stepSummary: "No live terminal session",
    nextAction:
      "The run record is still open, but its agent terminal is gone. Start this project again or return to Feedback and Retry.",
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

export function nextActionForWork(work: FeedbackWorkView, quotaDeath = false): string {
  // Deliberately does not name the alternatives. It used to list all five, and
  // that sentence went stale the moment the chooser started filtering to the
  // ones actually installed — the prose promised Cursor while the button below
  // it said Cursor was not installed.
  if (quotaDeath) return "Quota empty — switch to a provider that still has some.";
  if (work.queueReason) return work.queueReason;
  if (work.detail) return work.detail;
  if (work.phase === FEEDBACK_WORK_PHASE.WORKING) {
    return "Agent is generating. Inject to steer this session, or Ask Loki about the run.";
  }
  if (work.phase === FEEDBACK_WORK_PHASE.QUEUED) {
    return work.stepSummary ?? "Waiting for the builder.";
  }
  return work.label;
}

export function buildTerminalRunView(input: {
  runId: string;
  projectKey: string;
  work: FeedbackWorkView;
  lastProgressAt?: string | null;
  error?: string | null;
  /** Project live URL — used for the Preview link when the ledger says look. */
  liveUrl?: string | null;
  /** Override fix ledger (refreshed) when the snap's cache is stale. */
  fix?: FixShipping | null;
}): TerminalRunView {
  const quotaDeath = isQuotaDeath({ diagnostic: input.work.diagnostic, error: input.error });
  const fix = input.fix ?? input.work.ship ?? null;
  const finished =
    input.work.phase === FEEDBACK_WORK_PHASE.NEEDS_VERIFY ||
    input.work.phase === FEEDBACK_WORK_PHASE.DONE ||
    input.work.phase === FEEDBACK_WORK_PHASE.FAILED;
  const outcome =
    finished && fix
      ? buildRunOutcomeArtifacts(fix, { liveUrl: input.liveUrl ?? null })
      : null;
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
    outcome,
  };
}
