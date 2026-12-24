/**
 * Honest work-phase for visitor feedback — what the captain sees after
 * Implement. DB status stays new|dispatched|resolved|archived; this layer
 * answers the RUN-STATUS-SSOT labels: Queued / Starting / Working / Needs you
 * (`stuck`) / Failed / Done (`needs_verify` → confirm). See
 * docs/foundation/RUN-STATUS-SSOT.md.
 *
 * Working ⇔ post-prompt generation evidence (one alive bit). Inject-no-generate
 * is Needs you, never Working. Builder copy is channel-agnostic detail;
 * prefer cloud-first always-on box-runner — local only for laptop-locked work.
 *
 * "Done" means the live product changed (operator Resolve, or later a live
 * stamp / merged PR). An agent run finishing — or injectPrompt delivering a
 * prompt — is not Done. "dispatched" alone is not a user-facing word either.
 */
import { explainRunFailure } from "@/lib/feedback/failure-reason";
import { executionLineFor } from "@/lib/execution-status";
import { autoRetryNotice } from "@/lib/feedback/auto-reimplement-policy";
import { FEEDBACK_STATUS, type FeedbackStatus } from "@/lib/constants/statuses";
import { ORCH_STATE, type OrchestrationState } from "@/lib/orchestration/contract";
import { ORCHESTRATION_OUTCOME } from "@/lib/orchestration/contract";
import { isRunProgressFresh, RUN_PROGRESS_FRESH_MS } from "@/lib/run-progress";
import { FIX_SHIP_STATE, firstSentence, type FixShipping } from "@/lib/feedback/fix-shipping";
import { autoShipHoldNote, type AutoShipHold } from "@/lib/feedback/auto-ship";
import { summarizeRunStep } from "@/lib/feedback/run-step";
import type { RunEventKind } from "@/db/schema/run-events";

export const FEEDBACK_WORK_PHASE = {
  NOT_STARTED: "not_started",
  QUEUED: "queued",
  WORKING: "working",
  STUCK: "stuck",
  FAILED: "failed",
  /** Agent run closed ok — still waiting for live proof / operator Resolve. */
  NEEDS_VERIFY: "needs_verify",
  DONE: "done",
  ARCHIVED: "archived",
} as const;
export type FeedbackWorkPhase = (typeof FEEDBACK_WORK_PHASE)[keyof typeof FEEDBACK_WORK_PHASE];

/**
 * Who the item is blocked on. THE grouping key for every feedback surface:
 * the page's one question is "is anything waiting on me?", and DB status
 * cannot answer it — `dispatched` covers both an agent mid-run (nobody is
 * blocked) and a fix that merged and deployed an hour ago (entirely on you).
 * Grouping by status put "Stalled" under "In progress", which is the page
 * telling a person to relax about the one row that needed them.
 */
export const WAITING_ON = {
  /** The next move is the operator's: implement, retry, confirm. */
  YOU: "you",
  /** It moves by itself: an agent is generating, a green PR auto-merges, a deploy runs. */
  MACHINE: "machine",
  /** Finished or archived. */
  NOBODY: "nobody",
} as const;
export type WaitingOn = (typeof WAITING_ON)[keyof typeof WAITING_ON];

export type FeedbackWorkView = {
  phase: FeedbackWorkPhase;
  /** Who has to act next — see WAITING_ON. */
  waitingOn: WaitingOn;
  /** Claimed by a builder, not yet generating: the SSOT's Starting, which
   *  shares the QUEUED phase with Queued (canonical-status.ts tells them apart). */
  starting?: boolean;
  /** Short status word for the badge — never "dispatched". */
  label: string;
  /** One line of what to do / what happened. Written for a human, always.
   *  Never a raw run error — see `diagnostic`. */
  detail: string | null;
  /** The one-tap way out of a builder that is offline: hand the queued row to
   *  this builder (POST /api/control/reroute with `commandId`). */
  rerouteTo?: "cloud";
  /**
   * The run's raw error, for a disclosure the reader opens on purpose.
   *
   * This used to BE `detail`, so whatever an executor happened to write went
   * straight onto the card as if it were advice to the user. On /control that
   * printed, verbatim and twice: "Corrected 2026-08-24: repo evidence in the
   * run window belonged to a sibling run; this run was acked verified:false
   * and never started." That is an engineer's note to another engineer. It
   * tells a person looking at their own feedback queue nothing they can act
   * on, and it is the kind of thing that makes a surface read as debug output
   * someone forgot to remove.
   *
   * Keeping it — behind a disclosure rather than deleted — because when a run
   * really did fail for a legible reason, that reason is the most useful text
   * on the row. The fix is where it renders, not whether.
   */
  diagnostic?: string | null;
  /**
   * There is a terminal worth opening: the prompt reached an agent PTY. The row
   * links "Watch" to Terminal when this is true and "Open on Control" when it
   * is not — Terminal is empty before a session exists, and sending a reader
   * there to watch nothing was the first thing that made the loop feel broken.
   */
  watchable?: boolean;
  /**
   * There is a live agent PTY to attach — Terminal shows bytes. Distinct from
   * watchable: Watch itself is offered whenever a run exists (Queued included),
   * so the captain can see the hop even before a session exists.
   */
  terminalReady?: boolean;
  /** Short human line of the current hop — see run-step.ts. */
  stepSummary?: string | null;
  /** Dig-in reason while Queued / Starting — one sentence, not a wall. */
  queueReason?: string | null;
  /** Orchestration run Watch and Terminal share. */
  runId?: string | null;
  /**
   * The tab this run's agent is in: its parallel lane's own tab when it got
   * one, else null (the project's tab). Terminal must open THIS — the
   * project's tab holds a different agent when the run was given a lane.
   */
  terminalTab?: string | null;
  /** pending_commands id when still queued — polls live dispatch status. */
  commandId?: string | null;
  /** When the agent started on it (delivery, else run start). ISO. */
  since?: string | null;
  /** Last runner heartbeat — the PTY printed something. ISO. */
  lastActivityAt?: string | null;
  /**
   * The fix ledger, once the agent finished: where its change is on the way
   * to the live product. Drives the row's "Review PR" / "Check live" and is
   * why "Check live" no longer appears while the PR is still open.
   */
  ship?: FixShipping | null;
  /** The agent's own one-line account of what it did (first sentence of the handoff). */
  didLine?: string | null;
  /** Live page is worth opening: the change is merged and deployed (or we
   *  cannot see a deploy at all and the reader has to look). */
  checkLive?: boolean;
};

export type FeedbackRunSnapshot = {
  id: string;
  state: OrchestrationState;
  outcome: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  deliveredAt: string | null;
  /** payload.lastProgressAt — runner heartbeat, see src/lib/run-progress.ts. */
  lastProgressAt: string | null;
  /** payload.blocked — the runner named why the agent is quiet ("auth"). */
  blocked?: string | null;
  /** With blocked=permission: the question the agent is asking. */
  blockedQuestion?: string | null;
  /**
   * Runner inject ack: true = post-prompt generation confirmed; false =
   * inject-no-generate (prompt typed, agent never generated). Null/undefined
   * = older ack with no verdict. See docs/foundation/RUN-STATUS-SSOT.md.
   */
  injectVerified?: boolean | null;
  /** Runner ack warning (quota / not logged in / no session). */
  injectWarning?: string | null;
  error: string | null;
  /** summary.done — the agent's handoff line naming what it did (and its PR). */
  summaryDone?: string | null;
  /** payload.fix — the cached fix ledger (see fix-shipping.ts). */
  fix?: FixShipping | null;
  /** Furthest run_events hop — drives Watch step summary. */
  latestEventKind?: string | null;
  /** Open pending command still waiting / claimed. */
  pendingUnclaimed?: boolean;
  hostedPending?: boolean;
  commandId?: string | null;
  /** One auto-retry already spent — see retry-queued.ts. */
  feedbackAutoRetriedAt?: string | null;
  /** This run is Loki's own second attempt; why the first failed (auto-reimplement.ts). */
  autoRetriedBecause?: string | null;
  /** Agents a quota failover chain tried, as labels, in order (auto-reimplement.ts). */
  providersTried?: string[] | null;
  /**
   * The builder that owns this queue is offline. Channel-aware: a local-queued
   * job with Loki Desktop down is offline even when the cloud builder is up.
   */
  builderOffline?: boolean;
  /** pending_commands payload.channel for the open row. */
  builderChannel?: "cloud" | "local" | null;
  localOnline?: boolean;
  cloudOnline?: boolean;
  /** The project may run on the cloud builder instead of this computer
   *  (execution-access offlineFallbackChannel): no locus lock, cloneable repo. */
  cloudFallbackOk?: boolean;
  /**
   * The open run ahead of this one in the project's lane, when the per-project
   * FIFO gate is deliberately withholding this command (see findQueueBlockers).
   * Absent means the gate is not the reason this run has not started.
   */
  queuedBehind?: { runId: string; label: string | null; startedAt: string } | null;
  /** payload.sessionTab — the derived tab of a parallel lane (see parallel-run.ts). */
  sessionTab?: string | null;
};

const STARTING_MS = 90_000;
/** Delivered, then silent for this long = the honest word is Stalled. One
 *  window, owned by the progress contract, so runner and reader agree. */
const THINKING_MS = RUN_PROGRESS_FRESH_MS;

/** "2 min" / "1 h 05 min" — how long the agent has been on it. Minutes only:
 *  a seconds counter on a list that polls every 8 s reads as jitter. */
export function workElapsedLabel(fromIso: string | Date, now = Date.now()): string {
  const from = typeof fromIso === "string" ? Date.parse(fromIso) : fromIso.getTime();
  const minutes = Math.max(0, Math.floor((now - from) / 60_000));
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
}

/**
 * The one alive bit (RUN-STATUS-SSOT): Working only with post-prompt generation
 * evidence — not a boot redraw, not a bare progress timer, not inject-no-generate.
 */
export function hasPostPromptGeneration(
  run: FeedbackRunSnapshot,
  now: number = Date.now(),
): boolean {
  if (run.injectVerified === false) return false;
  // Runner confirmed generating — that is post-prompt evidence. Stay Working
  // until the freshness window expires (lastProgressAt, else deliveredAt).
  if (run.injectVerified === true) {
    return isRunProgressFresh(run.lastProgressAt ?? run.deliveredAt, now);
  }
  if (!run.lastProgressAt || !isRunProgressFresh(run.lastProgressAt, now)) return false;
  // Progress stamped before the prompt landed is boot/redraw, not generation.
  if (run.deliveredAt) {
    const progressMs = Date.parse(run.lastProgressAt);
    const deliveredMs = Date.parse(run.deliveredAt);
    if (!Number.isNaN(progressMs) && !Number.isNaN(deliveredMs) && progressMs < deliveredMs) {
      return false;
    }
  }
  const kind = run.latestEventKind;
  return kind === "generating" || kind === "progress";
}

/**
 * The one ask for a builder that is offline right now.
 *
 * Both offline readings send the operator to the same place, so the sentence
 * lives once: a run that never streamed and a run that streamed and then went
 * quiet differ in what already happened, not in what to do about it.
 */
function builderOfflineAsk(localQueue: boolean, cloudCanTake: boolean): string {
  if (localQueue && cloudCanTake)
    return "This computer is offline. The cloud runner can take it now.";
  return localQueue
    ? "Open Loki Desktop on your computer, or use Loki Cloud, then Retry"
    : "The cloud runner is offline. The work waits and starts when it reconnects, or Retry.";
}

/** The cloud can take this local-queued work right now: online, allowed by
 *  the project's locus, and a row still waiting to be moved. */
function cloudCanTake(run: FeedbackRunSnapshot): boolean {
  return (
    run.builderChannel === "local" &&
    run.cloudOnline === true &&
    run.cloudFallbackOk === true &&
    run.pendingUnclaimed === true &&
    !!run.commandId
  );
}

export function deriveFeedbackWork(
  status: FeedbackStatus,
  run: FeedbackRunSnapshot | null,
  now: number = Date.now(),
): FeedbackWorkView {
  const view = withStep(derivePhase(status, run, now), run, now);
  // A run that is Loki's own retry says so while it moves: the owner who saw
  // "Failed" and did nothing should read that nothing was needed.
  const retried =
    run?.autoRetriedBecause &&
    (view.phase === FEEDBACK_WORK_PHASE.QUEUED || view.phase === FEEDBACK_WORK_PHASE.WORKING) &&
    !view.detail
      ? { ...view, detail: autoRetryNotice(run.autoRetriedBecause) }
      : view;
  return { ...retried, waitingOn: waitingOnFor(retried) };
}

function withStep(
  view: Omit<FeedbackWorkView, "waitingOn">,
  run: FeedbackRunSnapshot | null,
  now: number,
): Omit<FeedbackWorkView, "waitingOn"> {
  if (!run) return view;
  const step = summarizeRunStep({
    latestKind: (run.latestEventKind as RunEventKind | null) ?? null,
    deliveredAt: run.deliveredAt,
    lastProgressAt: run.lastProgressAt,
    blocked: run.blocked,
    blockedQuestion: run.blockedQuestion ?? null,
    pendingUnclaimed: run.pendingUnclaimed,
    queuedBehind: run.queuedBehind ?? null,
    hosted: run.hostedPending === true,
    channel: run.builderChannel ?? null,
    localOnline: run.localOnline,
    cloudOnline: run.cloudOnline,
    now,
  });
  // derivePhase sets watchable only when a PTY exists; that becomes terminalReady.
  // We then widen watchable so Queued/Stuck still offer the Watch panel.
  const terminalReady = view.watchable === true;
  const inFlight =
    view.phase === FEEDBACK_WORK_PHASE.QUEUED ||
    view.phase === FEEDBACK_WORK_PHASE.WORKING ||
    view.phase === FEEDBACK_WORK_PHASE.STUCK;
  return {
    ...view,
    watchable: inFlight || terminalReady ? true : view.watchable,
    terminalReady,
    // Run-event hops describe an active machine. Once the run is closed they
    // are historical evidence, not the current step: showing “Agent is
    // working” beside “Live · confirm” is exactly the uncertainty this layer
    // exists to remove.
    stepSummary: inFlight ? step.summary : (view.stepSummary ?? null),
    queueReason: inFlight ? step.detail : (view.queueReason ?? null),
    runId: run.id,
    terminalTab: run.sessionTab ?? null,
    commandId: run.commandId ?? null,
    // Dig-in gets the queue reason when the row itself stays quiet.
    diagnostic: view.diagnostic ?? (inFlight ? step.detail : null),
  };
}

/**
 * Who acts next. Derived in ONE place from the phase and the fix ledger, so
 * a new phase cannot quietly land in the wrong column — every surface that
 * groups feedback reads this, nothing re-decides it.
 */
function waitingOnFor(view: Omit<FeedbackWorkView, "waitingOn">): WaitingOn {
  switch (view.phase) {
    case FEEDBACK_WORK_PHASE.DONE:
    case FEEDBACK_WORK_PHASE.ARCHIVED:
      return WAITING_ON.NOBODY;
    case FEEDBACK_WORK_PHASE.QUEUED:
    case FEEDBACK_WORK_PHASE.WORKING:
      return WAITING_ON.MACHINE;
    case FEEDBACK_WORK_PHASE.NEEDS_VERIFY: {
      // An open PR auto-merges and a running deploy finishes on their own;
      // everything else in this phase is a person's move (look, confirm,
      // retry). No ledger yet = we are still asking GitHub.
      const state = view.ship?.state;
      if (!view.ship) return WAITING_ON.MACHINE;
      return state === FIX_SHIP_STATE.PR_OPEN || state === FIX_SHIP_STATE.DEPLOYING
        ? WAITING_ON.MACHINE
        : WAITING_ON.YOU;
    }
    default:
      return WAITING_ON.YOU;
  }
}

function derivePhase(
  status: FeedbackStatus,
  run: FeedbackRunSnapshot | null,
  now: number,
): Omit<FeedbackWorkView, "waitingOn"> {
  if (status === FEEDBACK_STATUS.ARCHIVED) {
    return { phase: FEEDBACK_WORK_PHASE.ARCHIVED, label: "Archived", detail: null };
  }
  if (status === FEEDBACK_STATUS.RESOLVED) {
    return { phase: FEEDBACK_WORK_PHASE.DONE, label: "Done", detail: null };
  }
  if (status === FEEDBACK_STATUS.NEW) {
    // No detail. Every other phase's detail earns its line by carrying
    // something the badge cannot — an error string, a retry instruction,
    // where to watch. "No agent has been asked to fix this yet." carried
    // nothing: the badge already reads "Not started" and the row's only
    // button already reads "Implement". On a strip of five new items it
    // printed the same sentence five times, which is how a surface that is
    // supposed to say what needs you ends up mostly saying nothing.
    return {
      phase: FEEDBACK_WORK_PHASE.NOT_STARTED,
      label: "Not started",
      detail: null,
    };
  }

  // status === dispatched, but no run record. The run row is created BEFORE
  // the row flips to dispatched, so "no record" never means "still starting" —
  // it means run-create failed or the run was pruned. Calling this QUEUED made
  // it a phase with no exit: both surfaces polled it every 8s forever and the
  // QUEUED action set has no Retry. STUCK is the honest phase, and it carries
  // the Retry affordance.
  if (!run) {
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Not running",
      detail: "The run record is missing. Retry starts it again.",
    };
  }

  const since = run.deliveredAt ?? run.startedAt.toISOString();
  // RUNNING is a claim, not evidence of life. A delivered inject with no PTY
  // (live: "No session named Heidi on Cloud") used to sit on Working for tens
  // of minutes. Working requires a fresh runner heartbeat — bytes from a real
  // agent PTY — which is decided in the progress block below.

  // A queue state stored where an error goes ("Dispatch failed before the
  // prompt reached the agent: Loki will start this for you…") is not a
  // failure: nothing went wrong, the work waits for a builder. It read as a
  // red "Failed" with "It never reached an agent — check the runner" in the
  // Terminal's side panel (QA on 1aa00f8e, 2026-12-06). One calm line, no
  // Retry, no diagnostic.
  const queuedLine = executionLineFor(run.error);
  if (queuedLine && run.state !== ORCH_STATE.DONE && run.state !== ORCH_STATE.CLOSED) {
    return { phase: FEEDBACK_WORK_PHASE.QUEUED, label: "Queued", detail: queuedLine };
  }

  if (run.outcome === ORCHESTRATION_OUTCOME.UNCONFIRMED) {
    return {
      phase: FEEDBACK_WORK_PHASE.FAILED,
      label: "Never started",
      detail: explainRunFailure(run.error, { tried: run.providersTried ?? [] }),
      diagnostic: run.error?.slice(0, 400) ?? null,
    };
  }

  if (
    run.state === ORCH_STATE.ERROR ||
    run.outcome === ORCHESTRATION_OUTCOME.TIMEOUT ||
    run.outcome === ORCHESTRATION_OUTCOME.ERROR ||
    run.outcome === ORCHESTRATION_OUTCOME.HANG
  ) {
    return {
      phase: FEEDBACK_WORK_PHASE.FAILED,
      label: "Failed",
      detail: explainRunFailure(run.error, { tried: run.providersTried ?? [] }),
      diagnostic: run.error?.slice(0, 400) ?? null,
    };
  }

  if (
    run.state === ORCH_STATE.DONE ||
    run.state === ORCH_STATE.CLOSED ||
    run.state === ORCH_STATE.CLOSING
  ) {
    const ok =
      run.outcome === ORCHESTRATION_OUTCOME.SUCCESS ||
      run.outcome === ORCHESTRATION_OUTCOME.PARTIAL;
    if (ok) {
      // Not Done. SUCCESS/PARTIAL is the agent's claim that its session ended
      // well — not evidence the live UI changed. Done is only RESOLVED
      // (operator Resolve today; live stamp / merged PR later).
      return shippingView(run);
    }
    return {
      phase: FEEDBACK_WORK_PHASE.FAILED,
      label: "Failed",
      detail: explainRunFailure(run.error, { tried: run.providersTried ?? [] }),
      diagnostic: run.error?.slice(0, 400) ?? null,
    };
  }

  // waiting / idle — the ambiguous zone that previously read as success.
  const ageMs = now - run.startedAt.getTime();
  // Builder offline is known NOW — do not park under "moving on its own".
  // Telegram + dig-in; auto-retry cron may cold-start once Hermes/cloud returns.
  //
  // Gated on PROGRESS, not on delivery. The runner stamps executedAt on its
  // inject-ack (early, right after the prompt lands), so a claimed command is
  // "delivered" for almost the whole run; guarding on `!deliveredAt` meant the
  // branch could only ever fire in the first seconds, and a laptop closed one
  // minute in read "Starting" and then "Open Terminal — or Restart Fleet
  // Runner" — a terminal on a machine that is off. No bytes ever arrived and
  // the builder is down NOW: that is the whole diagnosis, delivered or not.
  // A run that did stream keeps its own reading below; this never touches it.
  if (!run.lastProgressAt && run.builderOffline) {
    const localQueue = run.builderChannel === "local";
    // Claimed-then-silent is a different sentence from never-claimed: the work
    // may have started on that machine, so the honest ask is to bring it back
    // rather than to re-dispatch blind.
    const claimed = !!run.deliveredAt;
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Needs you",
      detail: builderOfflineAsk(localQueue, cloudCanTake(run)),
      ...(cloudCanTake(run) ? { rerouteTo: "cloud" as const } : {}),
      // watchable filled by withStep (in-flight); no PTY yet → terminalReady false
      diagnostic: run.hostedPending
        ? "Cloud runner offline; hosted Hermes was queued but has not claimed yet."
        : localQueue
          ? `This computer (Loki Desktop) is offline${claimed ? " and the prompt was already handed to it. No output since." : ": no agent session until it reconnects"}, or switch the project to Cloud.`
          : `Cloud runner offline${claimed ? " and the prompt was already handed to it. No output since." : ": no agent session will appear until loki-box-runner is online (or Hermes accepts)"}.`,
    };
  }
  // Waiting its turn is not a fault, and must be read BEFORE the age-based
  // "never started" verdict below. Loki serialises per project: while one run
  // is open, the queue deliberately withholds the next command for that
  // project (fifoEligibilitySql). On 2026-09-17 a dispatch held that way was
  // reported as "Retry — or Open Terminal for why it never started" while the
  // panel under it said "confirm Loki Desktop is polling" — two wrong
  // sentences, contradicting each other, about a queue and a runner that were
  // both working. Retry cannot help: it only enqueues a second command that
  // the same gate withholds for the same reason.
  if (!run.deliveredAt && run.queuedBehind) {
    const ahead = run.queuedBehind.label?.trim();
    return {
      phase: FEEDBACK_WORK_PHASE.QUEUED,
      label: "Queued",
      detail: ahead
        ? `Behind “${ahead}” on this project, starts when that run finishes`
        : "Behind another run on this project: starts when that one finishes",
      since: run.queuedBehind.startedAt,
    };
  }
  if (!run.deliveredAt && ageMs > STARTING_MS) {
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Needs you",
      detail: "Retry, or Open Terminal for why it never started",
    };
  }
  if (!run.deliveredAt) {
    return {
      phase: FEEDBACK_WORK_PHASE.QUEUED,
      label: "Queued",
      // Badge + Watch step; Telegram interrupts when stuck.
      detail: null,
    };
  }
  // A quiet agent that is quiet FOR A REASON. This outranks every other
  // reading of silence, because it is the only one the operator can act on —
  // and acting on it takes ten seconds. On 2026-09-12 a dispatch sat silent
  // for thirteen minutes wanting a sign-in, while the row said "no output" and
  // George opened a terminal by hand to find out.
  if (run.blocked === "exited") {
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Agent stopped",
      detail: `${run.blockedQuestion?.trim() || "The agent process ended"} before the run finished. Try again`,
      watchable: true,
      since,
      lastActivityAt: run.lastProgressAt,
    };
  }
  if (run.blocked === "permission") {
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Needs you",
      detail: `The agent is asking: ${run.blockedQuestion?.trim() || "permission to run a tool"}: answer it on Watch`,
      watchable: true,
      since,
      lastActivityAt: run.lastProgressAt,
    };
  }
  if (run.blocked === "auth") {
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Needs you to sign in",
      detail: "Sign in on Watch",
      watchable: true,
      since,
      lastActivityAt: run.lastProgressAt,
    };
  }

  // Inject-no-generate: runner typed the prompt but the agent never generated.
  // Needs you immediately — never Working beside a dead inject.
  if (run.injectVerified === false) {
    const cause =
      run.injectWarning?.trim() ||
      "Prompt reached the agent, but it never started generating (quota, login, or dead session).";
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Needs you",
      detail: "Open Terminal, or switch AI tool / Restart Loki Desktop",
      watchable: true,
      since,
      lastActivityAt: run.lastProgressAt,
      diagnostic: cause.slice(0, 400),
    };
  }

  // One alive bit: Working only with post-prompt generation evidence.
  if (hasPostPromptGeneration(run, now)) {
    const activityAt = run.lastProgressAt ?? run.deliveredAt;
    return {
      phase: FEEDBACK_WORK_PHASE.WORKING,
      label: `Working · ${workElapsedLabel(since, now)}`,
      detail: null,
      watchable: true,
      since,
      lastActivityAt: activityAt,
      diagnostic: activityAt ? `Last output ${workElapsedLabel(activityAt, now)} ago` : null,
    };
  }
  if (run.lastProgressAt && isRunProgressFresh(run.lastProgressAt, now)) {
    // Fresh bytes but not post-prompt generation (boot redraw / pre-verify).
    return {
      phase: FEEDBACK_WORK_PHASE.QUEUED,
      label: "Starting",
      starting: true,
      detail: null,
      watchable: true,
      since,
      lastActivityAt: run.lastProgressAt,
      diagnostic: "PTY is up; waiting for post-prompt generation",
    };
  }
  if (run.lastProgressAt) {
    const worked = workElapsedLabel(since, Date.parse(run.lastProgressAt));
    const silent = workElapsedLabel(run.lastProgressAt, now);
    // A run that DID stream and then went quiet, on a builder that is offline
    // NOW. Freshness has expired, so the silence is not the agent thinking —
    // the machine carrying it is gone. Without this the row said "Open
    // Terminal", pointing at a PTY on a switched-off laptop: the same false
    // sentence #769 removed from runs that never streamed, left behind on the
    // ones that did. Only the diagnostic differs between the two, because only
    // the history differs; the ask is identical.
    if (run.builderOffline) {
      const localQueue = run.builderChannel === "local";
      return {
        phase: FEEDBACK_WORK_PHASE.STUCK,
        label: "Needs you",
        detail: builderOfflineAsk(localQueue, cloudCanTake(run)),
        ...(cloudCanTake(run) ? { rerouteTo: "cloud" as const } : {}),
        since,
        lastActivityAt: run.lastProgressAt,
        // Observation only: what it did before the builder went away, and how
        // long ago. Whether that work survived on the machine is not something
        // this can see, so it does not say.
        diagnostic: `Worked ${worked}, then the ${
          localQueue ? "computer with Loki Desktop" : "cloud runner"
        } went offline, silent ${silent}.`,
      };
    }
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Needs you",
      detail: "Open Terminal, or Retry",
      watchable: true,
      since,
      lastActivityAt: run.lastProgressAt,
      diagnostic: `Worked ${worked}, silent ${silent}`,
    };
  }
  const sinceDeliveryMs = now - Date.parse(run.deliveredAt);
  if (sinceDeliveryMs > THINKING_MS) {
    return {
      phase: FEEDBACK_WORK_PHASE.STUCK,
      label: "Needs you",
      detail: "Open Terminal, or Restart Loki Desktop",
      watchable: true,
      since,
      diagnostic: `Delivered ${workElapsedLabel(run.deliveredAt, now)} ago; not streaming / no generation`,
    };
  }
  // Delivered with no post-prompt evidence yet: Starting, never Working.
  return {
    phase: FEEDBACK_WORK_PHASE.QUEUED,
    label: "Starting",
    starting: true,
    detail: null,
    watchable: true,
    since,
  };
}

/**
 * The verify phase, told by the fix ledger. The agent's job ends at a pull
 * request; the product changes when that PR merges and deploys. Until the
 * ledger says "deployed", the honest button is "Review PR", not "Check live".
 */
function partialNote(partial: boolean): string {
  return partial ? " The agent reported only partial success." : "";
}

function shippingView(run: FeedbackRunSnapshot): Omit<FeedbackWorkView, "waitingOn"> {
  const didLine = firstSentence(run.summaryDone);
  const fix = run.fix ?? null;
  const base = {
    phase: FEEDBACK_WORK_PHASE.NEEDS_VERIFY,
    ship: fix,
    didLine,
    diagnostic: null,
  };
  // "partial" is the agent's word for its own session, not a status a person
  // reads on a row. It belongs in the sentence that tells them to look harder,
  // never inside the badge: "Live (partial) · confirm" is three ideas in a chip.
  const partial = run.outcome === ORCHESTRATION_OUTCOME.PARTIAL;
  if (!fix) {
    return {
      ...base,
      label: "Finished",
      detail: "Looking up where the change is…",
    };
  }
  const pr = fix.pr ? `PR #${fix.pr.number}` : "the change";
  switch (fix.state) {
    case FIX_SHIP_STATE.NO_EVIDENCE:
      // A pull request WAS found — it just belongs to other work, and saying
      // "none was found" would send the reader looking for a parsing bug.
      // Naming the number is what lets them check the call in one click.
      if (fix.foreignPr)
        return {
          ...base,
          label: "Finished · nothing shipped",
          detail: `The agent pointed at ${pr}, but GitHub says it was already open before this run started, so the run did not produce it. Retry, or Resolve if it was not a code change.`,
        };
      return {
        ...base,
        label: "Finished · nothing shipped",
        detail:
          "The agent reported success, but no pull request or push was found. Retry, or Resolve if it was not a code change.",
      };
    case FIX_SHIP_STATE.PUSHED:
      return {
        ...base,
        label: "Pushed · no PR",
        detail:
          "A branch was pushed but no pull request opened. Open it from the branch, then it can merge and deploy.",
      };
    case FIX_SHIP_STATE.PR_OPEN: {
      // Automatic shipping is on but declined: say what it is waiting for,
      // because "PR open" next to a switch the operator turned on otherwise
      // reads as the feature not working.
      const held = fix.autoShipHold ? autoShipHoldNote(fix.autoShipHold as AutoShipHold) : null;
      return {
        ...base,
        label: fix.unverified ? `${pr} · open?` : `${pr} · open`,
        detail: fix.unverified
          ? "GitHub could not be asked. This is what the agent claimed, unverified."
          : (held ?? `Not live yet. The page still shows the old version.${partialNote(partial)}`),
      };
    }
    case FIX_SHIP_STATE.PR_CLOSED:
      return {
        ...base,
        phase: FEEDBACK_WORK_PHASE.FAILED,
        label: `${pr} · closed`,
        detail:
          "The pull request was closed without merging. Nothing shipped. Retry with a note, or Resolve if it was withdrawn on purpose.",
      };
    case FIX_SHIP_STATE.MERGED:
      return {
        ...base,
        label: `${pr} · merged`,
        detail: `No deploy workflow ran on the merge commit, so the change lands whenever the site is next deployed.${partialNote(partial)}`,
        checkLive: true,
      };
    case FIX_SHIP_STATE.DEPLOYING:
      return {
        ...base,
        label: `${pr} · deploying`,
        detail: `Merged; ${fix.deploy?.name ?? "the deploy"} is running on the merge commit. Live in a few minutes.`,
      };
    case FIX_SHIP_STATE.DEPLOY_FAILED:
      return {
        ...base,
        phase: FEEDBACK_WORK_PHASE.FAILED,
        label: `${pr} · deploy failed`,
        detail: `Merged, but ${fix.deploy?.name ?? "the deploy"} failed on the merge commit. The live page still shows the old version.`,
      };
    case FIX_SHIP_STATE.DEPLOYED:
      // Honest about HOW it went live: its own deploy failed, and a later
      // deploy of the base branch (which contains the merge) shipped it.
      if (fix.liveVia === "later_deploy")
        return {
          ...base,
          label: "Live, check it",
          detail: `${fix.ownDeploy?.name ?? "The deploy"} failed on the merge commit; a later deploy shipped it.${partial ? " The agent reported only partial success. It is worth a closer look." : ""}`,
          checkLive: true,
        };
      if (fix.shippedByFleet)
        return {
          ...base,
          label: "Live, check it",
          detail: `Loki merged this and the site deployed.${partial ? " The agent reported only partial success. It is worth a closer look." : ""}`,
          checkLive: true,
        };
      return {
        ...base,
        // No sentence: the badge says what the row is, and the buttons under
        // it say "Watch the fix" and "Confirm". Repeating that as prose
        // printed the same 18 words on every deployed row.
        // "Live — check it", in the warning tone, never green: a green
        // "Shipped" chip under the "Needs you" heading, beside a "Done" lens
        // whose rows were also green, was the page contradicting itself
        // (operator, 2026-10-10). A bare green "Live" was tried before that
        // and read as "watch it live" (2026-09-28); the dash and the verb are
        // what make it an instruction.
        label: "Live, check it",
        detail: partial
          ? "The agent reported only partial success. It is worth a closer look."
          : null,
        checkLive: true,
      };
  }
}
