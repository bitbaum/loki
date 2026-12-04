/**
 * A run's one status, reconciled with whether an agent is still there.
 *
 * The canonical mapper (feedback/canonical-status.ts) reads a run the way a
 * feedback report needs it: how far the CHANGE got. Read about a run, that
 * kept two kinds of status that nobody could act on (19 Nov 2026):
 *
 *  - Needs you / Working on an OPEN run whose agent was gone. botsmann run
 *    51bbcc27 read "Needs you — asking for permission to run a tool" and loki
 *    run 3a5a7c2b "Needs you — no output for a while", while the runner said
 *    "No running agent" for both. Nothing was listening for an answer.
 *  - Working on a FINISHED run, weeks later: six sessions (BiasLens 12 Nov,
 *    PrintCraft 8 Nov, Farmhouse 3 Oct, …) read "working" above a track that
 *    said "Claude Code finished", because the result lookup that would have
 *    moved them on stops two days after a run.
 *
 * The rule (docs/foundation/RUN-STATUS-SSOT.md): Working and Needs you are for
 * a run that has a live agent. A finished run is Done or Failed; an open run
 * whose agent the runner no longer has is Failed, with the reason and Retry.
 * What is left to do with the change (review the pull request, look at the
 * live page) stays in `nextAction` and on the track.
 *
 * Pure. lib/run-track-load reads the facts and calls this, and every surface
 * reads its result: /api/control/sessions, Watch, the run and command routes.
 */
import {
  CANONICAL_CAUSE,
  CANONICAL_LABEL,
  CANONICAL_STATE,
  type CanonicalCause,
  type CanonicalStatus,
} from "@/lib/feedback/canonical-status";
import { normalizeTabName } from "@/lib/agent-config";

/** The runner's own account of what it is running, as last pushed. */
export type RunnerTabs = { openTabs: readonly string[]; observedAt: Date | null };

/**
 * After the prompt reached the agent, how long a runner snapshot must be newer
 * than that before a missing tab means the agent is gone. The tab opens before
 * the prompt is typed, so any later snapshot lists it; the margin covers the
 * two clocks.
 */
export const ALIVE_SNAPSHOT_MARGIN_MS = 30_000;

/**
 * Does the runner still have an agent for this run? True or false only when
 * it can be told: the prompt was delivered and the runner has reported since.
 * Null (unknown) when the snapshot is stale or older than the delivery, so a
 * runner that is merely slow to report never fails a run.
 */
export function runAgentAlive(input: {
  tab: string;
  deliveredAt: string | null | undefined;
  /** payload.blocked: "exited" is the runner saying the agent process ended. */
  blocked?: string | null;
  runner: RunnerTabs | null;
  /** The snapshot is fresh (builder-presence isHeartbeatFresh). */
  fresh: boolean;
}): boolean | null {
  if (input.blocked === "exited") return false;
  const delivered = input.deliveredAt ? Date.parse(input.deliveredAt) : NaN;
  const seen = input.runner?.observedAt?.getTime();
  if (!input.runner || !input.fresh || seen == null || !Number.isFinite(delivered)) return null;
  if (seen < delivered + ALIVE_SNAPSHOT_MARGIN_MS) return null;
  return tabListed(input.tab, input.runner);
}

/** Is `tab` among the tabs the runner lists? The match both readers share. */
function tabListed(tab: string, runner: RunnerTabs): boolean {
  const want = normalizeTabName(tab);
  return runner.openTabs.some((t) => normalizeTabName(t) === want);
}

/**
 * Is a tab's agent up NOW, by the runner's own list? True or false only when
 * the runner has reported recently; null (unknown) otherwise, so a runner that
 * is merely slow or offline never makes a live session read as ended.
 */
export function tabAlive(tab: string, runner: RunnerTabs | null, fresh: boolean): boolean | null {
  if (!runner || !fresh) return null;
  return tabListed(tab, runner);
}

/** The sentence and the move when the agent went away without answering. */
export const AGENT_GONE_REASON =
  "The agent is no longer running on the builder, and it exited without answering.";
export const AGENT_GONE_ACTION = "Agent exited without answering; Retry";

/** A finished run whose change did not get where it was going. */
const FINISHED_FAILED: ReadonlySet<CanonicalCause> = new Set([
  CANONICAL_CAUSE.RUN_FAILED,
  CANONICAL_CAUSE.STALLED,
  CANONICAL_CAUSE.BUILDER_OFFLINE,
  CANONICAL_CAUSE.NOTHING_SHIPPED,
  CANONICAL_CAUSE.PR_CLOSED,
  CANONICAL_CAUSE.DEPLOY_FAILED,
  CANONICAL_CAUSE.AGENT_GONE,
]);

/** Why a finished run is Done while its change is still on the way. */
const FINISHED_REASON: Partial<Record<CanonicalCause, string>> = {
  [CANONICAL_CAUSE.LOOKING_UP_RESULT]:
    "The agent finished. Where its change went is not on record; the track shows what was found.",
  [CANONICAL_CAUSE.PR_OPEN]: "The agent finished and opened a pull request; it has not merged yet.",
  [CANONICAL_CAUSE.DEPLOYING]: "The agent finished; its change was merged and was deploying.",
  [CANONICAL_CAUSE.AGENT_STARTING]: "The run closed before its agent started.",
  [CANONICAL_CAUSE.WAITING_FOR_BUILDER]: "The run closed before a builder picked it up.",
  [CANONICAL_CAUSE.AGENT_GENERATING]: "The agent finished.",
};

const MOVING_OR_WAITING: ReadonlySet<string> = new Set([
  CANONICAL_STATE.QUEUED,
  CANONICAL_STATE.STARTING,
  CANONICAL_STATE.WORKING,
  CANONICAL_STATE.NEEDS_YOU,
]);

export function reconcileRunStatus(
  status: CanonicalStatus,
  run: {
    finished: boolean;
    /** Closed with outcome success or partial. */
    finishedWell: boolean;
    /** runAgentAlive: null when the runner cannot tell. */
    agentAlive: boolean | null;
  },
): CanonicalStatus {
  if (run.finished) {
    if (!MOVING_OR_WAITING.has(status.state)) return status;
    const failed = !run.finishedWell || FINISHED_FAILED.has(status.cause);
    const state = failed ? CANONICAL_STATE.FAILED : CANONICAL_STATE.DONE;
    return {
      ...status,
      state,
      label: CANONICAL_LABEL[state],
      reason: status.reason ?? FINISHED_REASON[status.cause] ?? "The agent finished.",
    };
  }
  // Queued is not a claim that anything runs: nothing to reconcile.
  if (run.agentAlive !== false || status.state === CANONICAL_STATE.QUEUED) return status;
  if (!MOVING_OR_WAITING.has(status.state)) return status;
  return {
    ...status,
    state: CANONICAL_STATE.FAILED,
    label: CANONICAL_LABEL.failed,
    cause: CANONICAL_CAUSE.AGENT_GONE,
    reason: AGENT_GONE_REASON,
    nextAction: { kind: "retry", who: "you", label: AGENT_GONE_ACTION, request: null },
  };
}
