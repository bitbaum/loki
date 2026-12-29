/**
 * Inject core — SSOT for dispatching a prompt into a project's agent session.
 *
 * Extracted verbatim from the /api/inject route so server-side callers (the
 * Loki messages route) can dispatch WITHOUT a self-HTTP round-trip. Behavior is
 * identical to the route: it returns `{ status, body }` where the route used to
 * return `NextResponse.json(body, { status })`. The route stays the thin
 * boundary (body parse + auth + the 401 log); everything after auth lives here.
 *
 * This path is autopilot-critical — keep it behavior-preserving.
 */
import {
  classifyExecutionFailure,
  EXECUTION_STATUS,
  isQueuedForLoki,
} from "@/lib/execution-status";
import { profileJob } from "@/lib/autopilot-routing";
import { routeForJob, type RoutedJob } from "@/lib/route-for-job";
import { sessionModelFor, sessionTitleFor } from "@/lib/session-model";
import { ensureUserProjectEntityLinks, getOrgProjects } from "@/db/queries/user-projects";
import type { UserProject } from "@/db/schema";
import { resolveImageTokens, type AgentImage } from "@/lib/agent-attachments";
import {
  ORCHESTRATION_ADAPTER_IDS,
  ORCHESTRATION_TASK_INTENT_IDS,
  DEFAULT_ADAPTER_ID,
  renderProjectContextBlock,
  renderDirectTask,
  type OrchestrationTaskIntentId,
  type AdapterId,
} from "@/lib/orchestration";
import { getProjectContext } from "@/db/queries/project-context";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import { pickLaunchTool } from "@/lib/agents/launch-registry";
import { isRuntimeAvailable } from "@/lib/runtime";
import { ORCH_STATE } from "@/lib/orchestration/contract";
import { workspaceIdFor } from "@/lib/agent-execution/ownership";
import { executeInject } from "@/lib/executor";
import {
  coldStartWorkspaceDir,
  offlineFallbackChannel,
  requestedDispatchChannel,
  pickDispatchChannel,
  projectChannelLock,
} from "@/lib/execution-access";
import { hostedRunnerServes } from "@/lib/hosted-runner/serves";
import { resolveRunEngine } from "@/lib/build-engine/resolve";
import {
  isLokiKeyEngine,
  LOKI_KEY_CAP_REACHED_MESSAGE,
  RUN_ENGINE,
} from "@/lib/build-engine/allowance";
import {
  attachLokiKeyReservation,
  releaseLokiKeyReservation,
  reserveLokiKeyRun,
} from "@/db/queries/loki-key-spend";
import type { RunnerChannel } from "@/db/schema/pending-commands";
import {
  createOrchestrationEvent,
  createOrchestrationEventOnce,
} from "@/db/queries/orchestration-events";
import {
  createOrchestrationRun,
  closeRunUndelivered,
  isProjectBusy,
  mergeRunPayload,
  stampRunDelivered,
  stampRunCommandId,
} from "@/db/queries/orchestration-runs";
import { emitRunEvent } from "@/db/queries/run-events";
import { insertPromptHistory } from "@/db/queries/prompt-history";
import { getProjectState, persistProjectRuntimeIfNewer } from "@/db/queries/project-states";
import { deriveProjectStateKey, projectStateDescription } from "@/lib/control-states";
import { logDebug } from "@/db/queries/debug-logs";
import { promptFingerprint, recordControlAuditEvent } from "@/db/queries/control-audit-events";
import { enqueueHostedDispatchCommand, findQueueBlockers } from "@/db/queries/pending-commands";
import { isHostedBuilderPref } from "@/lib/constants/statuses";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { holdForTool } from "@/lib/runs/tool-choice";
import { queuedBehindSentence, rerouteNotice } from "@/lib/dispatch-status";
import { builderHoldsNewWork } from "@/lib/builder-presence";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { BUILDER_UPDATING_SENTENCE } from "@/lib/runner-update-hold";
import { assembleInjectPrompt } from "@/lib/inject-prompt";
import { getOpenEscalationBlock } from "@/db/queries/run-escalations";
import { sessionOpenUrl } from "@/lib/dispatch-card";
import { findInjectProject } from "@/lib/inject-project";
import { refuseWithoutPlace } from "@/lib/no-place-check";
import { tellOwnerQueuedForLoki } from "@/lib/kickoff/queued-for-loki";
import { isDemoUserId } from "@/lib/demo-guard";
import { isOperatorId } from "@/lib/auth/operator";
import { DEMO_DENIAL_COPY } from "@/config/demo";
import {
  agentAvoidingSpent,
  agentRerouteSentence,
  type AgentReroute,
} from "@/lib/dispatch-agent-route";
import type { OrangeCatRunOrigin } from "@/lib/integrations/orangecat-run-update";
import type { DispatchSession, WhenBusy } from "@/lib/orchestration/busy-placement";

type ResolvedAdapter = (typeof ORCHESTRATION_ADAPTER_IDS)[number];

export type InjectParams = {
  tab: string;
  /** Stable entity project id; when supplied names are transport labels only. */
  projectId?: string;
  /** Disable an alternate hosted executor for actions tied to a tracked run. */
  allowHostedFallback?: boolean;
  freshPrd?: import("@/db/schema/orchestration-runs").PrdBuildMark;
  promptKey?: string;
  customPrompt?: string;
  /** Safe history wording for internal tasks that carry a short-lived capability. */
  displayPrompt?: string;
  adapter?: ResolvedAdapter;
  /** Per-dispatch model override (e.g. Loki's composer model picker). Wins over
   *  the project's stored modelPref; the runner reads it on auto-launch. */
  model?: string;
  /** The attempt this one answers: what it ran on when it failed (R93). */
  failedOn?: { model: string; effort?: string | null };
  /** The branch a new worktree is cut from. Absent: the project's default. */
  baseBranch?: string;
  runId?: string;
  /** Push the close outcome to chat (Telegram). Set by chat-originated
   *  dispatches (Loki's fleet skill) — see lib/orchestration/notify-close.ts. */
  notifyOnClose?: boolean;
  /** The Loki conversation this dispatch came from; the close outcome is
   *  posted back into it. */
  conversationId?: string;
  /** Set when OrangeCat sent the task: its outcome is posted back there
   *  (integrations/orangecat-run-update). */
  orangecat?: OrangeCatRunOrigin;
  /** Claude's native session identity. Tabs remain transport only. */
  sessionId?: string;
  /** What the session is called: its tab's label and the CLI's own header
   *  (`claude --name`). Without one the request's first line is used. */
  title?: string;
  /**
   * Prefer this builder when the project is not locus-locked. Phone Implement
   * passes "cloud" so work lands on the always-on box-runner instead of a
   * laptop whose lid is closed (builder_pref: local).
   */
  builderChannel?: RunnerChannel;
  /**
   * When true, a queued dispatch with no live builder and no hosted fallback
   * fails instead of sitting "Queued / Not running" forever. Boss-mode: attach
   * to a real worker or say what to do next — never queue into the void.
   */
  refuseOfflineQueue?: boolean;
  /** Screenshots for the agent to open AS IMAGES: the runner writes each to a
   *  file and the prompt's placeholder becomes its path (lib/agent-attachments).
   *  A prompt carrying them is always queued for a runner — typing it straight
   *  into a live PTY would leave the placeholders unresolved. */
  attachments?: AgentImage[];
  /**
   * What to do when the project already has a run open. Default "queue": the
   * message waits its turn behind that run, in the project's own session.
   * "lane" asks for a parallel run in its own worktree when one is free
   * (LOKI_PARALLEL_DISPATCH), for work that stands apart from the open run.
   * See orchestration/busy-placement.ts.
   */
  whenBusy?: WhenBusy;
  /**
   * "fresh": a new session in its own worktree for this one prompt, closed
   * when it reports. Never typed into the project's shared session; refused
   * when it cannot have a lane of its own. Default: the shared session.
   */
  session?: DispatchSession;
  /**
   * What happens when this account has no builder and a person at Loki starts
   * the work (execution-status "queued-for-loki"). The words are kept and the
   * operator is told, by default whenever a person waits for the outcome
   * (`notifyOnClose`). "save": kept only, for a caller that sends one request
   * to several projects and tells the operator once. "leave": the caller does
   * both itself.
   */
  forLoki?: "save-and-tell" | "save" | "leave";
};

export type InjectResult = { status: number; body: Record<string, unknown> };

type ResolvedTarget = {
  dbMatch: UserProject;
  canonical: string;
  projectPath: string | null;
  projectId: string | null;
};

type BuiltPrompt = { prompt: string; promptLabel: string };

function isInjectResult(value: object): value is InjectResult {
  return "status" in value && "body" in value;
}

/** Resolve canonical tab name and project path — own projects first, then org
 *  team projects. Returns the 404 result (with its warn log and audit row) when
 *  the caller named a project they cannot reach. */
async function resolveInjectTarget(
  params: InjectParams,
  userId: string,
): Promise<ResolvedTarget | InjectResult> {
  const { tab, promptKey, customPrompt } = params;
  const [dbProjects, dbTeamProjects] = await Promise.all([
    ensureUserProjectEntityLinks(userId).catch(() => []),
    getOrgProjects(userId).catch(() => []),
  ]);
  const dbMatch =
    findInjectProject(dbProjects, tab, params.projectId) ??
    findInjectProject(dbTeamProjects, tab, params.projectId);
  if (!dbMatch) {
    logDebug({
      source: "api/inject",
      level: "warn",
      message: `Project not found: ${params.projectId ?? tab}`,
      meta: { userId, tab, hasPromptKey: !!promptKey, hasCustomPrompt: !!customPrompt },
    });
    recordControlAuditEvent({
      userId,
      projectKey: tab,
      tabName: tab,
      event: "inject_request",
      source: "api/inject",
      action: "refused",
      reason: "Project not found",
      queueLength: null,
      blockerCount: null,
      promptHash: null,
      promptPreview: customPrompt?.slice(0, 220) ?? promptKey ?? null,
      meta: { hasPromptKey: !!promptKey, hasCustomPrompt: !!customPrompt },
    });
    return { status: 404, body: { error: `Project not found: ${params.projectId ?? tab}` } };
  }
  return {
    dbMatch,
    canonical: dbMatch.name,
    projectPath: dbMatch.dirPath ?? null,
    projectId: dbMatch.entityProjectId ?? null,
  };
}

/** Honor the project's per-row agent preference when the caller didn't pin one.
 *  Without this the runner defaults to "claude" for every project regardless
 *  of agent_pref, so a Gemini project gets a Claude launch and a Cursor
 *  project gets Claude too. The DB column is text, so validate it's still a
 *  supported adapter before trusting it. */
function resolveEventAdapter(
  adapter: ResolvedAdapter | undefined,
  dbMatch: UserProject,
): ResolvedAdapter {
  if (!adapter && dbMatch.agentPref) {
    const ids = ORCHESTRATION_ADAPTER_IDS as readonly string[];
    if (ids.includes(dbMatch.agentPref)) return dbMatch.agentPref as ResolvedAdapter;
  }
  return adapter ?? DEFAULT_ADAPTER_ID;
}

/** Local: build the prompt with session context. These imports read /tmp
 *  files — only safe locally. The tab is the canonical project name; the
 *  owned PTY is keyed by it, and there is no other terminal to resolve. */
async function buildLocalPrompt(args: {
  userId: string;
  canonical: string;
  effectiveTab: string;
  promptKey?: string;
  customPrompt?: string;
  eventAdapter: ResolvedAdapter;
  /** A fresh one-off: none of the shared session's notes or recovery state. */
  oneOff?: boolean;
}): Promise<BuiltPrompt | InjectResult> {
  const { userId, canonical, effectiveTab, promptKey, customPrompt, eventAdapter, oneOff } = args;
  const { readPrompts, readPromptMeta } = await import("@/lib/agent-config");

  // Broad intents can use the project roadmap. Explicit user tasks are kept
  // focused and rely on the repository's own instructions.
  const [projectContext, escalationBlock] = await Promise.all([
    customPrompt ? Promise.resolve(null) : getProjectContext(userId, canonical).catch(() => null),
    // Open escalation ladder — the last failure fed back to the agent with a
    // rung-specific instruction. Mirrors assembleInjectPrompt, and like it
    // leaves a fresh one-off out.
    oneOff ? Promise.resolve("") : getOpenEscalationBlock(userId, canonical).catch(() => ""),
  ]);
  const contextBlock = renderProjectContextBlock(projectContext ?? undefined);
  const withContext = (body: string) =>
    [contextBlock || null, escalationBlock || null, body].filter(Boolean).join("\n\n");

  if (customPrompt) {
    return {
      prompt: withContext(renderDirectTask(customPrompt)),
      promptLabel: customPrompt.slice(0, 40),
    };
  }
  if (!promptKey) {
    return { status: 400, body: { error: "promptKey or customPrompt required" } };
  }
  const prompts = readPrompts();
  const base = prompts[promptKey];
  if (!base) return { status: 400, body: { error: `Unknown prompt key: ${promptKey}` } };
  // Project state context — same description shown on the badge
  // tooltip, prepended so the agent reasons from the same WHY.
  const injectRow = await getProjectState(userId, effectiveTab).catch(() => null);
  const stateKey = deriveProjectStateKey({
    agentRunning: injectRow?.agentRunning,
    tabOpen: injectRow?.tabOpen,
    sessionStatus: injectRow?.sessionStatus,
    readyAt: injectRow?.readyAt ? Math.floor(injectRow.readyAt.getTime() / 1000) : null,
    lockAt: injectRow?.lockAt ? Math.floor(injectRow.lockAt.getTime() / 1000) : null,
    closingAt: injectRow?.closingAt ? Math.floor(injectRow.closingAt.getTime() / 1000) : null,
    closedAt: injectRow?.closedAt ? Math.floor(injectRow.closedAt.getTime() / 1000) : null,
  });
  // Adapter owns prompt enrichment: the claude seam appends
  // ~/.loki/sessions/<tab>.md (identical to the prior buildPromptWithSession
  // call); adapters without a session seam fall back to identity.
  const enrichPrompt =
    (await import("@/lib/orchestration/adapter-registry")).adapterFor(eventAdapter)?.enrichPrompt ??
    ((b: string) => b);
  const meta = readPromptMeta().find((m) => m.key === promptKey);
  return {
    // The enrichment is the SHARED session's: its last handoff and an
    // instruction to update its file. A fresh one-off gets neither; the lane
    // gives it its own file (lane-prompt promptForOneOff).
    prompt: withContext(
      oneOff ? base : enrichPrompt(base, effectiveTab, projectStateDescription(stateKey)),
    ),
    promptLabel: meta ? `${meta.icon} ${meta.label}` : promptKey,
  };
}

/** Remote (cloud host): assemble the same task + handoff as Control. */
async function buildRemotePrompt(args: {
  userId: string;
  canonical: string;
  projectPath: string | null;
  projectId: string | null;
  eventAdapter: ResolvedAdapter;
  promptKey?: string;
  customPrompt?: string;
  eventModel?: string;
  liveUrl?: string | null;
  oneOff?: boolean;
}): Promise<BuiltPrompt | InjectResult> {
  const assembled = await assembleInjectPrompt({
    userId: args.userId,
    projectKey: args.canonical,
    projectPath: args.projectPath ?? args.canonical,
    projectId: args.projectId,
    adapter: args.eventAdapter,
    promptKey: args.promptKey,
    customPrompt: args.customPrompt,
    model: args.eventModel,
    liveUrl: args.liveUrl,
    oneOff: args.oneOff,
  });
  if (!assembled.ok) return { status: assembled.status, body: { error: assembled.error } };
  return { prompt: assembled.prompt, promptLabel: assembled.promptLabel };
}

/** Open a tracked run for every trackable dispatch, on BOTH the cloud and the
 *  local-runtime path. Previously the local path was excluded (it relied on
 *  home/worker.ts to open the run), but that worker was retired in the
 *  bash-daemon kill — leaving local dispatches with no run at all, so Activity
 *  showed "0 runs / 0 finished". The control poll closes it when the agent's
 *  session handoff reports ready (see closeRunFromSession). */
async function openTrackedRun(
  params: InjectParams,
  userId: string,
  ctx: {
    projectId: string | null;
    canonical: string;
    resolvedProjectPath: string;
    eventAdapter: ResolvedAdapter;
    eventIntent?: OrchestrationTaskIntentId;
    eventModel?: string;
    /** The session's title, kept on the run so every list can say it. */
    sessionTitle?: string;
    /** The model Loki chose, when nobody named one, and why (R93). */
    route?: RoutedJob;
    /** What was asked, to file its result under a kind of work (R93). */
    request?: string | null;
    promptLabel: string;
    /** Which engine pays for this run (lib/build-engine/allowance.ts). */
    engine?: string;
  },
): Promise<string | undefined> {
  try {
    const run = await createOrchestrationRun({
      userId,
      projectId: ctx.projectId,
      adapter: ctx.eventAdapter,
      intent: ctx.eventIntent ?? "custom",
      state: ORCH_STATE.WAITING,
      projectKey: ctx.canonical,
      projectPath: ctx.resolvedProjectPath,
      payload: {
        projectId: ctx.projectId,
        projectKey: ctx.canonical,
        projectPath: ctx.resolvedProjectPath,
        model: ctx.eventModel,
        ...(ctx.sessionTitle ? { sessionTitle: ctx.sessionTitle } : {}),
        ...(ctx.request ? { workClass: profileJob(ctx.request).workClass } : {}),
        ...(ctx.route
          ? {
              routeReason: ctx.route.reason,
              effort: ctx.route.effort,
              ...(ctx.route.notes ? { routeNotes: ctx.route.notes } : {}),
            }
          : {}),
        ...(ctx.engine ? { engine: ctx.engine } : {}),
        ...(params.notifyOnClose ? { notifyOnClose: true } : {}),
        ...(params.conversationId ? { conversationId: params.conversationId } : {}),
        ...(params.orangecat ? { orangecat: params.orangecat } : {}),
      },
    });
    // Run ledger: the first hop declares itself (Stage 1 of the
    // execution-substrate redesign — every hop is an event, silence is
    // visible by definition).
    void emitRunEvent(run.id, userId, "dispatched", {
      intent: ctx.eventIntent ?? "custom",
      projectKey: ctx.canonical,
      promptLabel: ctx.promptLabel,
    });
    return run.id;
  } catch (err) {
    console.error("[inject] tracked-run create failed:", err);
    return undefined;
  }
}

/** Run local filesystem side-effects — the server process can always write to /tmp
 *  regardless of whether an owned PTY is live for this tab. */
async function writeLocalInjectSideEffects(
  userId: string,
  ctx: {
    effectiveTab: string;
    promptKey?: string;
    promptLabel: string;
    eventAdapter: ResolvedAdapter;
    nowS: number;
  },
) {
  const { effectiveTab, promptKey, promptLabel, eventAdapter, nowS } = ctx;
  const [{ stateFile, clearHandshakeFiles }, fs] = await Promise.all([
    import("@/lib/agent-config"),
    import("fs"),
  ]);

  fs.writeFileSync(
    stateFile.prompt(effectiveTab),
    JSON.stringify({
      key: promptKey ?? "custom",
      label: promptLabel,
      startedAt: nowS,
      source: "inject",
      adapter: eventAdapter,
    }),
  );

  clearHandshakeFiles(effectiveTab);

  if (promptKey === "hard_stop") {
    fs.writeFileSync(stateFile.sentinel(effectiveTab), "");
    fs.writeFileSync(stateFile.closing(effectiveTab), String(nowS));
    fs.writeFileSync(stateFile.closed(effectiveTab), String(nowS));
  } else if (promptKey === "close_session") {
    fs.writeFileSync(stateFile.sentinel(effectiveTab), "");
    fs.writeFileSync(stateFile.closing(effectiveTab), String(nowS));
  } else {
    try {
      fs.unlinkSync(stateFile.closing(effectiveTab));
    } catch {
      /* gone */
    }
  }
}

/** A project pinned to the HOSTED builder never touches a runner PTY: the
 *  task goes straight to the hosted runner (Hermes, in its own clone, on the
 *  providers the box already holds keys for), which closes the tracked run
 *  with the PR as evidence. This is the unattended path that needs no Claude
 *  credential — see HOSTED_BUILDER_PREF. */
async function dispatchToHostedBuilder(
  userId: string,
  ctx: {
    canonical: string;
    effectiveTab: string;
    projectId: string | null;
    gitUrl: string;
    prompt: string;
    runId?: string;
    eventIntent?: OrchestrationTaskIntentId;
    nowS: number;
  },
): Promise<InjectResult> {
  const hostedId = await enqueueHostedDispatchCommand(userId, {
    projectKey: ctx.canonical,
    gitUrl: ctx.gitUrl,
    task: ctx.prompt,
    ...(ctx.runId ? { runId: ctx.runId } : {}),
    ...(ctx.projectId ? { projectId: ctx.projectId } : {}),
  });
  void createOrchestrationEventOnce(
    {
      userId,
      projectId: ctx.projectId,
      projectKey: ctx.canonical,
      eventType: "continue_requested",
      source: "hosted-runner",
      adapter: "hermes" as AdapterId,
      intent: ctx.eventIntent,
      detail: "Routed to the hosted runner (Hermes): project pinned to the hosted runner",
      happenedAt: new Date(ctx.nowS * 1000),
    },
    `hosted-dispatch:${hostedId}`,
  ).catch((err) => console.error("[inject] hosted event emit failed:", err));
  return {
    status: 200,
    body: {
      ok: true,
      tab: ctx.effectiveTab,
      mode: "queued",
      channel: null,
      commandId: hostedId,
      runnerConnected: true,
      hostedDispatchId: hostedId,
      hostedRunner: "hermes",
      ...(ctx.runId && { runId: ctx.runId }),
    },
  };
}

type ExecuteInjectResult = Awaited<ReturnType<typeof executeInject>>;

/** Everything a dispatch outcome needs to name itself in the ledger. */
type OutcomeContext = {
  effectiveTab: string;
  canonical: string;
  projectId: string | null;
  resolvedProjectPath: string;
  ptyWorkspaceId: string;
  eventAdapter: ResolvedAdapter;
  eventIntent?: OrchestrationTaskIntentId;
  eventModel?: string;
  eventEffort?: string;
  /** The session's title: the tab's label and the CLI's `--name`. */
  sessionTitle?: string;
  promptKey?: string;
  promptLabel: string;
  customPrompt?: string;
  displayPrompt?: string;
  prompt: string;
  runId?: string;
  runtimeAvailable: boolean;
  nowS: number;
};

/** The host's logs are unreliable from our env, so we persist to the DB.
 *  Capture failures in debug_logs so post-incident forensics can answer
 *  "what actually broke" without depending on log retention. */
function recordInjectFailure(
  userId: string,
  result: Extract<ExecuteInjectResult, { ok: false }>,
  ctx: OutcomeContext,
): InjectResult {
  logDebug({
    source: "api/inject",
    level: "error",
    message: `Injection failed: ${result.error}`,
    meta: {
      userId,
      tab: ctx.effectiveTab,
      canonical: ctx.canonical,
      mode: result.mode,
      adapter: ctx.eventAdapter,
      promptKey: ctx.promptKey ?? null,
      promptLabel: ctx.promptLabel,
      customPromptLen: ctx.customPrompt?.length ?? 0,
      runtimeAvailable: ctx.runtimeAvailable,
    },
  });
  // Mirror the task_started emit on the failure branch so the
  // started/failed pair closes in orchestration_events — without this,
  // every failed inject left an orphan task_started with no paired
  // completion of any kind (task_completed OR task_failed).
  createOrchestrationEvent({
    userId,
    projectId: ctx.projectId,
    projectKey: ctx.canonical,
    eventType: "task_failed",
    source: "api-inject",
    adapter: ctx.eventAdapter,
    intent: ctx.eventIntent,
    detail: `${ctx.promptLabel}: ${result.error}`.slice(0, 400),
    happenedAt: new Date(ctx.nowS * 1000),
  }).catch((err) => console.error("[inject] db write failed:", err));
  const fingerprint = promptFingerprint(ctx.prompt);
  recordControlAuditEvent({
    userId,
    projectId: ctx.projectId,
    projectKey: ctx.canonical,
    tabName: ctx.effectiveTab,
    event: "inject_request",
    source: "api/inject",
    action: "failed",
    reason: result.error,
    promptHash: fingerprint.promptHash,
    promptPreview: fingerprint.promptPreview,
    meta: {
      mode: result.mode,
      adapter: ctx.eventAdapter,
      model: ctx.eventModel ?? null,
      promptKey: ctx.promptKey ?? "custom",
      runtimeAvailable: ctx.runtimeAvailable,
    },
  });
  const code = (result as { code?: string }).code;
  const queued = classifyExecutionFailure(result.error) ?? classifyExecutionFailure(code);
  const policyStatus =
    code === "builder-required" || code === "fresh-session-unavailable"
      ? 409
      : code === "cloud-builder-private"
        ? 403
        : 500;
  return {
    status: policyStatus,
    body: {
      // Waiting for Loki is said in the status model's one line, with its
      // code; any other failure says what happened, without a tooling prefix.
      error: queued ? EXECUTION_STATUS[queued].line : `It did not start: ${result.error}`,
      ...(queued ? { code: queued, label: EXECUTION_STATUS[queued].label } : code ? { code } : {}),
    },
  };
}

/**
 * "Saved" has to be true: a refused dispatch left only its run, and the words
 * the person wrote were in no list anyone could start it from. False when
 * they could not be kept.
 */
async function saveForLoki(userId: string, ctx: OutcomeContext): Promise<boolean> {
  if (!ctx.runId) return false;
  try {
    await insertPromptHistory(userId, {
      projectId: ctx.projectId,
      projectKey: ctx.canonical,
      projectPath: ctx.resolvedProjectPath,
      adapter: ctx.eventAdapter,
      intent: ctx.eventIntent ?? "custom",
      customPrompt: ctx.displayPrompt ?? ctx.customPrompt ?? null,
      runId: ctx.runId,
      resolvedPrompt: ctx.displayPrompt ?? ctx.prompt,
    });
    return true;
  } catch (err) {
    console.error("[inject] saving a request for Loki failed:", err);
    return false;
  }
}

const NOT_SAVED_LINE =
  "Loki could not save this, so nobody will start it. Send it again in a moment.";

/** Everything a delivered dispatch leaves behind: prompt history, the direct-mode
 *  delivery stamp and runtime row, the lifecycle events, and the audit row. */
function recordInjectSuccess(
  userId: string,
  result: Extract<ExecuteInjectResult, { ok: true }>,
  ctx: OutcomeContext,
) {
  // Prompt history records the user's request in both modes. A queued remote
  // request is not active work until the runner actually injects it and pushes
  // fresh runtime state back to the control plane.
  insertPromptHistory(userId, {
    projectId: ctx.projectId,
    projectKey: ctx.canonical,
    projectPath: ctx.resolvedProjectPath,
    adapter: ctx.eventAdapter,
    intent: ctx.eventIntent ?? "custom",
    customPrompt: ctx.displayPrompt ?? ctx.customPrompt ?? null,
    // Link the prompt to the run it became — the run was opened above, so the
    // id exists by the time the prompt is recorded. Null only when run
    // creation failed or the intent is untrackable; the prompt row survives
    // either way (the ledger must not lose a dispatch to a failed join).
    runId: ctx.runId,
    // `prompt` is the fully assembled body — custom text or rendered intent
    // template — that was injected into the agent's tab. Internal tasks carrying
    // a capability supply safe display wording instead. Persisting it makes
    // "Next best" rows showable as the actual prompt in the activity view.
    resolvedPrompt: ctx.displayPrompt ?? ctx.prompt,
  }).catch((err) => console.error("[inject] db write failed:", err));

  if (result.mode === "direct") {
    // Direct mode injected straight into the live PTY, so the prompt HAS
    // reached the agent — there is no runner ack to stamp it later. Without
    // this, `deliveredAt` would mean "queued and ack'd" rather than simply
    // "delivered", and the close path could not read its absence as proof of
    // non-delivery. Same field, one meaning, both transports.
    if (ctx.runId) void stampRunDelivered(ctx.runId, userId);
    persistProjectRuntimeIfNewer({
      projectKey: ctx.canonical,
      projectId: ctx.projectId,
      userId,
      workspaceId: ctx.ptyWorkspaceId,
      tabName: ctx.effectiveTab,
      runtimeObservedAt: new Date(),
      currentPromptKey: ctx.promptKey ?? "custom",
      currentPromptLabel: ctx.promptLabel,
      currentPromptStartedAt: new Date(ctx.nowS * 1000),
    }).catch((err) => console.error("[inject] db write failed:", err));
  }

  createOrchestrationEvent({
    userId,
    projectId: ctx.projectId,
    projectKey: ctx.canonical,
    eventType:
      ctx.promptKey === "close_session" || ctx.promptKey === "hard_stop"
        ? "close_requested"
        : "continue_requested",
    source: "api-inject",
    adapter: ctx.eventAdapter,
    intent: ctx.eventIntent,
    detail: ctx.promptLabel,
    happenedAt: new Date(ctx.nowS * 1000),
  }).catch((err) => console.error("[inject] db write failed:", err));

  if (result.mode === "direct") {
    createOrchestrationEvent({
      userId,
      projectId: ctx.projectId,
      projectKey: ctx.canonical,
      eventType: "task_started",
      source: "api-inject",
      adapter: ctx.eventAdapter,
      intent: ctx.eventIntent,
      detail: ctx.promptLabel,
      happenedAt: new Date(ctx.nowS * 1000),
    }).catch((err) => console.error("[inject] db write failed:", err));
  }

  const fingerprint = promptFingerprint(ctx.prompt);
  recordControlAuditEvent({
    userId,
    projectId: ctx.projectId,
    projectKey: ctx.canonical,
    tabName: ctx.effectiveTab,
    event: "inject_request",
    source: "api/inject",
    action: result.mode === "queued" ? "queued" : "injected",
    reason:
      result.mode === "queued"
        ? (result as { runnerConnected?: boolean }).runnerConnected === false
          ? EXECUTOR_COPY.inject.queuedOfflineApi
          : EXECUTOR_COPY.inject.queuedForRunner
        : "Injected into local runtime",
    promptHash: fingerprint.promptHash,
    promptPreview: fingerprint.promptPreview,
    commandId: result.mode === "queued" ? (result as { commandId: string }).commandId : null,
    meta: {
      adapter: ctx.eventAdapter,
      model: ctx.eventModel ?? null,
      promptKey: ctx.promptKey ?? "custom",
      promptLabel: ctx.promptLabel,
      runtimeAvailable: ctx.runtimeAvailable,
    },
  });
}

/** Producer for the hosted runner: when the local Loki Desktop is offline, a
 *  WORK dispatch doesn't have to wait forever — auto-route it to the hosted
 *  runner (Hermes), which clones the repo, makes the change, and opens a PR.
 *  Only for real coding tasks with a git URL — never for lifecycle commands
 *  (close/stop) or projects we can't clone. Hermes uses its own configured
 *  Nous model, so we deliberately don't pass the local agent's model pref. */
async function routeToHostedFallback(
  userId: string,
  ctx: {
    canonical: string;
    gitUrl: string;
    prompt: string;
    projectId: string | null;
    eventIntent?: OrchestrationTaskIntentId;
  },
): Promise<string | undefined> {
  const hostedDispatchId = await enqueueHostedDispatchCommand(userId, {
    projectKey: ctx.canonical,
    gitUrl: ctx.gitUrl,
    task: ctx.prompt,
  }).catch((err) => {
    console.error("[inject] hosted-dispatch enqueue failed:", err);
    return undefined;
  });
  // Make the offline→hosted routing decision visible in Activity, not just a
  // response flag — same orchestration_events stream, attributed to the real
  // executor (Hermes). Deduped by command id so a retry can't double-count.
  if (hostedDispatchId) {
    void createOrchestrationEventOnce(
      {
        userId,
        projectId: ctx.projectId,
        projectKey: ctx.canonical,
        eventType: "continue_requested",
        source: "hosted-runner",
        adapter: "hermes" as AdapterId,
        intent: ctx.eventIntent,
        detail: "Auto-routed to hosted runner (Hermes): local runner offline",
        happenedAt: new Date(),
      },
      `hosted-dispatch:${hostedDispatchId}`,
    ).catch((err) => console.error("[inject] hosted event emit failed:", err));
  }
  return hostedDispatchId;
}

type PreparedDispatch = {
  dbMatch: UserProject;
  outcome: OutcomeContext;
  injectFn: (() => Promise<void>) | null;
  ptyBacked: boolean;
  projectBusy: boolean;
  /** The builder asked for; null when the decision's floor applies. */
  pinnedChannel: RunnerChannel | null;
  /** The builder that takes the work if `pinnedChannel` is offline now. */
  offlineFallback: RunnerChannel | null;
  isLifecycle: boolean;
  projectPath: string | null;
  runtimeAvailable: boolean;
};

/** Hand the prepared dispatch to the executor, then record what came back:
 *  the failure ledger, or prompt history + lifecycle events + audit, the
 *  offline hosted fallback, and the response body the route returns. */
async function executeAndReport(
  params: InjectParams,
  userId: string,
  prepared: PreparedDispatch,
): Promise<InjectResult> {
  const {
    dbMatch,
    outcome,
    injectFn,
    ptyBacked,
    projectBusy,
    pinnedChannel,
    offlineFallback,
    isLifecycle,
    projectPath,
    runtimeAvailable,
  } = prepared;
  const {
    effectiveTab,
    canonical,
    projectId,
    eventAdapter,
    eventModel,
    eventEffort,
    sessionTitle,
    promptKey,
    promptLabel,
    prompt,
    runId,
  } = outcome;

  const result = await executeInject(
    {
      tab: effectiveTab,
      queueOnly: runtimeAvailable && (!ptyBacked || Boolean(params.attachments?.length)),
      prompt,
      ...(params.attachments?.length ? { attachments: params.attachments } : {}),
      promptKey,
      promptLabel,
      adapter: eventAdapter,
      model: eventModel,
      ...(eventEffort ? { effort: eventEffort } : {}),
      // Named by the caller: applied to a live session at its next idle point.
      ...(params.model?.trim() && eventModel ? { applyModel: true } : {}),
      name: sessionTitle,
      projectId,
      projectKey: canonical,
      runId,
      sessionId: params.sessionId,
      // A known checkout wins. Without one, hand the queue the directory the
      // runner will clone into — executeInject chooses DISPATCH (cold start)
      // over INJECT (tab puppeting) by whether `dir` is present.
      dir:
        (projectChannelLock(dbMatch) === null &&
        (pinnedChannel ?? pickDispatchChannel(dbMatch)) === "cloud"
          ? coldStartWorkspaceDir(canonical, dbMatch.gitUrl)
          : null) ??
        projectPath ??
        coldStartWorkspaceDir(canonical, dbMatch.gitUrl),
      projectBusy,
      whenBusy: params.whenBusy,
      session: params.session,
      freshPrd: params.freshPrd,
      ...(params.baseBranch?.trim() ? { baseBranch: params.baseBranch.trim() } : {}),
      ...(pinnedChannel ? { channel: pinnedChannel } : {}),
      // Lifecycle commands act on a PTY that exists on one machine; they never
      // fall through.
      offlineFallback:
        offlineFallback && !isLifecycle
          ? { channel: offlineFallback, dir: coldStartWorkspaceDir(canonical, dbMatch.gitUrl) }
          : null,
    },
    userId,
    injectFn ?? (() => Promise.reject(new Error("Runtime unavailable"))),
  );

  if (!result.ok) {
    const forLoki = isQueuedForLoki(result.error);
    // A close or a stop has nothing to keep: there is no session to act on.
    const saving = forLoki && !isLifecycle && params.forLoki !== "leave";
    if (saving && !(await saveForLoki(userId, outcome))) {
      if (runId)
        await closeRunUndelivered(runId, userId, NOT_SAVED_LINE, {
          notify: false,
          ladder: false,
        }).catch((err) => console.error("[inject] close unsaved run failed:", err));
      return { status: 503, body: { ok: false, error: NOT_SAVED_LINE, code: "not-saved" } };
    }
    // The run was opened as WAITING before delivery was tried. Left open, a
    // refused dispatch read as work in line forever: on the live site
    // (2026-10-15) an account with no builder piled up six "waiting" runs, and
    // Loki told it its work was queued when none of it ever could start.
    if (runId) {
      await closeRunUndelivered(runId, userId, result.error, {
        notify: false,
        // "No free lane for a fresh session" is a choice the caller can
        // retry, not a sign the project is failing: four of them used to
        // reach the human rung and page the owner, with no agent ever run.
        // Nor is work that waits for a person at Loki.
        ladder: !forLoki && (result as { code?: string }).code !== "fresh-session-unavailable",
      }).catch((err) => console.error("[inject] close refused run failed:", err));
    }
    if (saving && (params.forLoki ?? (params.notifyOnClose ? "save-and-tell" : "save")) !== "save")
      await tellOwnerQueuedForLoki(userId, [{ id: projectId, name: canonical }]);
    return recordInjectFailure(userId, result, outcome);
  }

  recordInjectSuccess(userId, result, outcome);

  const queuedOffline =
    result.mode === "queued" && (result as { runnerConnected?: boolean }).runnerConnected === false;
  // The builder the row was actually given — the pinned one, unless it was
  // offline and the fallback took the work.
  const queued = result.mode === "queued" ? result : null;
  // The queue says where it went; a direct inject ran on this runtime, whose
  // channel is the project's own floor.
  const channel = queued?.channel ?? pinnedChannel ?? pickDispatchChannel(dbMatch);
  const reroutedFrom = queued?.reroutedFrom ?? null;

  if (runId && result.mode === "queued") {
    const cid = (result as { commandId?: string }).commandId;
    if (cid) void stampRunCommandId(runId, userId, cid);
  }

  let hostedDispatchId: string | undefined;
  if (
    params.allowHostedFallback !== false &&
    queuedOffline &&
    !isLifecycle &&
    dbMatch.gitUrl &&
    (await hostedRunnerServes(userId))
  ) {
    hostedDispatchId = await routeToHostedFallback(userId, {
      canonical,
      gitUrl: dbMatch.gitUrl,
      prompt,
      projectId,
      eventIntent: outcome.eventIntent,
    });
  }

  // Boss-mode: never accept "Queued" when no builder will pick it up. Close the
  // tracked run so feedback does not sit Working/Not running with no PTY, and
  // return one next action the operator can take from Telegram/phone.
  if (params.refuseOfflineQueue && queuedOffline && !hostedDispatchId) {
    if (runId) {
      await closeRunUndelivered(
        runId,
        userId,
        "No runner online (cloud box-runner / Loki Desktop) to claim the command",
      ).catch((err) => console.error("[inject] close undelivered failed:", err));
    }
    return {
      status: 503,
      body: {
        ok: false,
        error: "No runner is online to run this.",
        nextAction:
          "Loki Cloud is offline. Open Loki Desktop on a computer, or try again when Loki Cloud is back.",
        code: "builder-offline",
        warning: "runner-offline",
        channel,
        ...(runId ? { runId } : {}),
      },
    };
  }

  const notice = rerouteNotice(channel, reroutedFrom);
  // Queued in the project's own session behind its open run (not given a
  // lane of its own): the claim gate holds it until that run has closed.
  const queuedBehind = result.mode === "queued" && projectBusy && !queued?.parallelTab;
  // Queued for Loki Cloud that is behind the deploy: it holds new work
  // until it has restarted (lib/runner-update-hold). Say so now, with the
  // bound, instead of "starting shortly" over a task that sits for minutes.
  // What it waits behind, said with the run, its start and its last work.
  const blocker =
    queuedBehind && runId
      ? ((await findQueueBlockers([runId]).catch(() => new Map())).get(runId) ?? null)
      : null;
  const builderUpdating =
    result.mode === "queued" &&
    !queuedOffline &&
    channel === "cloud" &&
    builderHoldsNewWork(
      (await getRuntimeSnapshot(userId, "cloud").catch(() => null))?.runnerVersion,
    );
  return {
    status: 200,
    body: {
      ok: true,
      tab: effectiveTab,
      // A reroute said in words too: a caller reading only `channel` would
      // take a project pinned to an offline computer for one that runs on the
      // cloud. A runner-offline message further down replaces it.
      ...(notice ? { message: notice } : {}),
      // Waiting behind the project's open run, or held for the runner's
      // update: said after the reroute, in the order they will be lived.
      ...(queuedBehind || builderUpdating
        ? {
            ...(queuedBehind ? { queuedBehind: true } : {}),
            ...(blocker
              ? {
                  waitingOn: {
                    runId: blocker.runId,
                    label: blocker.label,
                    since: blocker.startedAt.toISOString(),
                    lastProgressAt: blocker.lastProgressAt?.toISOString() ?? null,
                  },
                }
              : {}),
            ...(builderUpdating ? { builderUpdating: true } : {}),
            message: [
              notice,
              queuedBehind ? queuedBehindSentence(blocker) : null,
              // The update hold's bound ("five minutes at the latest") is not
              // the bound of a task that also waits behind an open run: the
              // run is what it waits on, and promising five minutes was false.
              builderUpdating && !queuedBehind ? BUILDER_UPDATING_SENTENCE : null,
            ]
              .filter(Boolean)
              .join(" "),
          }
        : {}),
      mode: result.mode,
      agent: eventAdapter,
      // Which builder this went to. The operator should never have to guess
      // which machine has their work — especially when it queues.
      channel,
      ...(reroutedFrom ? { reroutedFrom } : {}),
      // A lane of its own: the tab this run's session lives in, and whether it
      // is a one-off that closes when it reports.
      ...(queued?.parallelTab ? { sessionTab: queued.parallelTab } : {}),
      // What the session starts on and is called, so a caller need not read
      // a tab id to know which is which.
      ...(eventModel ? { model: eventModel } : {}),
      ...(sessionTitle ? { title: sessionTitle } : {}),
      ...(queued?.parallelTab && params.session === "fresh" ? { session: "fresh" } : {}),
      // Where a person opens this session in Loki, on any device.
      openUrl: sessionOpenUrl(queued?.parallelTab ?? effectiveTab, channel, runId ?? null),
      ...(result.mode === "queued" && {
        commandId: (result as { commandId: string }).commandId,
        // "Queued" is not "the builder took it": whether it started, or was
        // refused there, is read here.
        statusUrl: `/api/control/commands/${(result as { commandId: string }).commandId}`,
        runnerConnected: (result as { runnerConnected?: boolean }).runnerConnected ?? null,
      }),
      // Fail loud, not silent: a dispatch that queued with no live runner says so,
      // so the UI can warn instead of pretending it's running.
      ...(queuedOffline && {
        warning: "runner-offline",
        message: hostedDispatchId
          ? EXECUTOR_COPY.inject.hostedAndLocal
          : EXECUTOR_COPY.inject.queuedOnly,
        ...(hostedDispatchId && { hostedDispatchId, hostedRunner: "hermes" }),
      }),
      ...(runId && { runId }),
    },
  };
}

/**
 * Resolve the target project, build the prompt, and dispatch it (direct local
 * inject or queued for Loki Desktop). Returns the same payload/status the
 * /api/inject route returns. `userId` is already authenticated by the caller.
 */
export async function injectPrompt(params: InjectParams, userId: string): Promise<InjectResult> {
  // The demo tenant is read-only (config/demo.ts): no build, no agent, no
  // spend, whatever route or queue drain led here (layer 2, lib/demo-guard.ts).
  if (await isDemoUserId(userId)) {
    return {
      status: 403,
      body: {
        ok: false,
        error: DEMO_DENIAL_COPY.dispatch,
        demoBlocked: true,
        code: "demo-read-only",
      },
    };
  }
  const sink: { reroute?: AgentReroute } = {};
  const result = await injectPromptOnce(params, userId, sink);
  const r = sink.reroute;
  if (!r || result.status >= 400) return result;
  const runId = typeof result.body.runId === "string" ? result.body.runId : null;
  if (runId) {
    await mergeRunPayload(runId, {
      reroutedFrom: r.from,
      reroutedBecause: r.because,
      reroutedWhy: r.why,
    }).catch(() => undefined);
  }
  return {
    ...result,
    body: {
      ...result.body,
      agent: r.to,
      agentReroutedFrom: r.from,
      agentNotice: agentRerouteSentence(r),
    },
  };
}

async function injectPromptOnce(
  params: InjectParams,
  userId: string,
  sink: { reroute?: AgentReroute },
): Promise<InjectResult> {
  const { promptKey, customPrompt, adapter } = params;
  const runtimeAvailable = isRuntimeAvailable();
  let runId = params.runId;

  const target = await resolveInjectTarget(params, userId);
  if (isInjectResult(target)) return target;
  const { dbMatch, canonical, projectPath, projectId } = target;

  if (params.freshPrd && isHostedBuilderPref(dbMatch.builderPref)) {
    return {
      status: 409,
      body: { ok: false, error: "Choose a builder with CLI sessions before assigning an agent." },
    };
  }

  // Nowhere to work: said before a run is opened, not ten minutes into one.
  // A close or a stop acts on a session that exists, never on a folder.
  if (promptKey !== "close_session" && promptKey !== "hard_stop") {
    const refusal = await refuseWithoutPlace(userId, dbMatch, {
      fresh: params.session === "fresh",
    });
    if (refusal) return refusal;
  }

  // Is this project backed by a live Loki-owned PTY (server-side launch)?
  // The executor registry is the SSOT — a live handle means we drive the agent's
  // stdin directly. No live workspace → there is no agent to type at, so the
  // prompt is queued as a dispatch below (cloud mode never has one; injectFn is
  // null there).
  const ptyWorkspaceId = workspaceIdFor(userId, canonical);
  const ptyExecutor = runtimeAvailable ? (await import("@/lib/agent-execution")).executor : null;
  const ptyHandle = ptyExecutor ? ptyExecutor.get(ptyWorkspaceId) : null;
  const ptyBacked = !!ptyHandle && ptyHandle.status !== "exited";

  let eventAdapter = resolveEventAdapter(adapter, dbMatch);
  let orderedModel: string | null = null;
  let pickedForStart = false;
  // Nobody pinned an agent (a chat message, a voice turn): do not walk into
  // one Loki has just watched run out (lib/dispatch-agent-route).
  if (!adapter) {
    const routed = await agentAvoidingSpent(userId, dbMatch, eventAdapter);
    // Never on another tool without the person's word (R70). A run already
    // opened by its caller is that caller's to settle.
    if (routed.hold && !params.runId && !params.freshPrd) {
      const { adapter: _none, runId: _open, ...rest } = params;
      const held = await holdForTool(userId, routed.hold, {
        type: "prompt",
        params: { ...rest, ...(projectId ? { projectId } : {}) },
      });
      return {
        status: 409,
        body: {
          ok: false,
          code: "tool-choice",
          error: held.sentence,
          queuedActionId: held.actionId,
          queuedActionTitle: held.title,
        },
      };
    }
    if (
      routed.rerouted &&
      (ORCHESTRATION_ADAPTER_IDS as readonly string[]).includes(routed.agent)
    ) {
      eventAdapter = routed.agent as ResolvedAdapter;
      sink.reroute = routed.rerouted;
    } else if (!routed.hold && !ptyBacked && customPrompt && !params.runId) {
      const channel =
        projectChannelLock(dbMatch) ?? params.builderChannel ?? pickDispatchChannel(dbMatch);
      const launch = await loadLaunchMachines(userId).catch(() => null);
      const machine = launch?.machines.find(
        (m) => m.id === channel && m.online && !m.disabledReason,
      );
      const live = machine?.sessions.some((tab) => tab.toLowerCase() === canonical.toLowerCase());
      if (machine && (!live || params.session === "fresh")) {
        const first = pickLaunchTool(
          machine.tools.filter((tool) => !tool.billed),
          null,
          launch?.engineOrder,
        );
        const selected = machine.tools.find((tool) => tool.id === first);
        if (selected && (ORCHESTRATION_ADAPTER_IDS as readonly string[]).includes(selected.id)) {
          eventAdapter = selected.id as ResolvedAdapter;
          orderedModel = selected.modelDefault ?? null;
          pickedForStart = true;
        }
      }
    }
  }

  // Model override: a caller-supplied model (Loki's composer model picker) wins
  // over the project's stored modelPref. The runner's execute_inject auto-launch
  // reads payload.model and prefers it over the conf-file model, so a project
  // pinned to "opus" launches Claude with opus and a one-off dispatch pinned to
  // "gpt-5" gets gpt-5 instead of the runner's hardcoded gpt-5.4 default.
  // Given to the CLI at spawn (`--model`), never typed as `/model`. The owner's
  // own asks default to the strongest model the builder offers (session-model).
  // When nobody named a model, Loki routes from the job and the live inventory
  // (R93). Grok is never chosen automatically.
  const routed =
    !params.model?.trim() && !orderedModel && customPrompt
      ? await routeForJob(userId, {
          itemId: canonical,
          text: customPrompt,
          tool: eventAdapter,
          channel: params.builderChannel ?? "cloud",
          failedOn: params.failedOn ?? null,
        })
      : null;
  const routedModel = params.model?.trim() || orderedModel || routed?.model;
  const eventModel = (
    await sessionModelFor(userId, {
      adapter: eventAdapter,
      asked: routedModel,
      projectPref:
        (params.freshPrd || pickedForStart) && eventAdapter !== dbMatch.agentPref
          ? null
          : dbMatch.modelPref,
      channel: params.builderChannel ?? null,
    })
  ).model;
  const eventEffort = routed && routed.model === eventModel ? routed.effort : undefined;
  const sessionTitle = sessionTitleFor({ title: params.title, request: customPrompt });

  const effectiveTab = canonical;
  const built = runtimeAvailable
    ? await buildLocalPrompt({
        userId,
        canonical,
        effectiveTab,
        promptKey,
        customPrompt,
        eventAdapter,
        oneOff: params.session === "fresh",
      })
    : await buildRemotePrompt({
        userId,
        canonical,
        projectPath,
        projectId,
        eventAdapter,
        promptKey,
        customPrompt,
        eventModel,
        liveUrl: dbMatch.liveUrl,
        oneOff: params.session === "fresh",
      });
  if (isInjectResult(built)) return built;
  const { prompt, promptLabel } = built;

  const eventIntent: OrchestrationTaskIntentId | undefined =
    promptKey && ORCHESTRATION_TASK_INTENT_IDS.includes(promptKey as OrchestrationTaskIntentId)
      ? (promptKey as OrchestrationTaskIntentId)
      : customPrompt
        ? "custom"
        : undefined;

  const resolvedProjectPath = projectPath ?? canonical;
  const nowS = Math.floor(Date.now() / 1000);

  // Build the local injection function. PTY-backed agents are driven directly via
  // the executor (write to the owned PTY's stdin). Null in cloud mode →
  // executeInject queues for the runner.
  // Local + live owned PTY: write straight into it. Local + no PTY: there is
  // no agent to type at, so the prompt is QUEUED as a dispatch (cold start)
  // for the runner — visible in Control, never a keystroke into a guessed tab.
  const injectFn =
    runtimeAvailable && ptyBacked
      ? async () => {
          ptyExecutor?.write(ptyWorkspaceId, prompt.endsWith("\r") ? prompt : `${prompt}\r`);
        }
      : null;

  const trackableIntent = eventIntent !== "hard_stop" && eventIntent !== "close_session";
  // Whoever asks pays: a build on the person's own engine is never counted;
  // one on Loki's engine is a welcome build or a plan build, and past them
  // the dispatch is refused here with the way forward — never queued to a
  // builder whose key the box has already withdrawn.
  const engine = trackableIntent
    ? await resolveRunEngine(userId)
    : ({ ok: true, engine: undefined } as const);
  if (!engine.ok) {
    return {
      status: 409,
      body: { ok: false, error: engine.message, code: "engine-exhausted" },
    };
  }
  // A run on Loki's own key reserves its cost against the month's ONE cap
  // before it starts, under a lock (db/queries/loki-key-spend.ts), so two
  // dispatches at the same instant cannot both take the last room. Lost the
  // race at the cap: the operator's run goes on their own engine, anyone
  // else's is refused with the way forward.
  let runEngine: string | undefined = engine.engine;
  let reservationId: string | null = null;
  if (trackableIntent && isLokiKeyEngine(runEngine)) {
    const reserved = await reserveLokiKeyRun({ userId, engine: runEngine! });
    if (reserved) reservationId = reserved.id;
    else if (isOperatorId(userId)) runEngine = RUN_ENGINE.OWN;
    else
      return {
        status: 409,
        body: { ok: false, error: LOKI_KEY_CAP_REACHED_MESSAGE, code: "engine-exhausted" },
      };
  }
  if (!runId && trackableIntent) {
    runId = await openTrackedRun(params, userId, {
      engine: runEngine,
      projectId,
      canonical,
      resolvedProjectPath,
      eventAdapter,
      eventIntent,
      eventModel,
      sessionTitle,
      request: customPrompt,
      // Only the reason for the model the run actually got.
      ...(routed && routed.model === eventModel ? { route: routed } : {}),
      promptLabel,
    });
  }
  if (reservationId) {
    // The run's recorded cost now stands in for the reserve; with no run to
    // attach to, nothing will start, so the room is given back.
    if (runId) await attachLokiKeyReservation(reservationId, runId).catch(() => {});
    else await releaseLokiKeyReservation(reservationId).catch(() => {});
  }

  // The shared tab's prompt and handshake files describe the shared session.
  // A fresh one-off runs in a lane of its own and must not touch them.
  if (runtimeAvailable && params.session !== "fresh") {
    await writeLocalInjectSideEffects(userId, {
      effectiveTab,
      promptKey,
      promptLabel,
      eventAdapter,
      nowS,
    });
  }

  // Serialize same-project dispatch: if another agent's run is already ahead of
  // ours for this project, executeInject queues this one for the runner instead
  // of colliding in the shared tab/PTY/checkout (it drains FIFO when our run
  // becomes the oldest open one). Lifecycle intents (hard_stop/close_session)
  // must always fire to interrupt the running agent. Fail open on a DB hiccup —
  // never block a dispatch on a transient error.
  const lifecycleIntent = promptKey === "hard_stop" || promptKey === "close_session";
  const projectBusy =
    !lifecycleIntent &&
    (await isProjectBusy(userId, canonical, { excludeRunId: runId }).catch(() => false));

  // The queue holds a busy project's dispatch back by its run: the claim gate
  // releases it once it is the oldest open run (fifoEligibilitySql). A row
  // with no run has nothing to hold it by and is claimable at once, so a
  // message whose run could not be recorded would be typed into the session
  // it was meant to wait for. Refuse it instead; nothing was sent.
  if (projectBusy && trackableIntent && !runId) {
    return {
      status: 503,
      body: {
        ok: false,
        error: `${canonical} is busy, and Loki could not record this request, so it cannot wait its turn. Nothing was sent; send it again in a moment.`,
        code: "run-not-recorded",
      },
    };
  }

  // Name the builder that will run this. A command with no channel is claimable
  // by EVERY runner at once, so leaving it open is a race the always-on box
  // loses to whatever desktop is polling — and closing the lid then kills the
  // work the desktop just claimed. The answer is stored on the project (locus
  // lock, then builder_pref, then the cloud floor) — never guessed from which
  // runner happens to be online.
  // Locus lock always wins. Otherwise a caller-preferred channel (feedback
  // Implement → cloud) overrides the stored laptop pref so phone taps do not
  // queue for a machine nobody is watching.
  const isLifecycle = promptKey === "close_session" || promptKey === "hard_stop";
  // Lifecycle commands (close/stop) have no PTY to act on here and are answered
  // as a no-op, so they are never routed to the hosted builder.
  // The hosted runner serves one account (hosted-runner/serves.ts): for
  // anyone else the stored "hosted" choice is a dead letter and the dispatch
  // takes the ordinary route below instead of queueing for nothing.
  if (
    isHostedBuilderPref(dbMatch.builderPref) &&
    !isLifecycle &&
    dbMatch.gitUrl &&
    (await hostedRunnerServes(userId))
  ) {
    return await dispatchToHostedBuilder(userId, {
      canonical,
      effectiveTab,
      projectId,
      gitUrl: dbMatch.gitUrl,
      // The hosted builder has no runner to write image files: say so in the
      // prompt rather than leave placeholders it would puzzle over.
      prompt: params.attachments?.length ? resolveImageTokens(prompt, new Map()) : prompt,
      runId,
      eventIntent,
      nowS,
    });
  }
  // What is ASKED for: a lock, a caller's named builder, a stored choice —
  // or nothing, and the decision applies its floor to this account's rights
  // (execution-access.ts requestedDispatchChannel).
  const pinnedChannel =
    projectChannelLock(dbMatch) ?? params.builderChannel ?? requestedDispatchChannel(dbMatch);
  // A caller that asked for a builder by name gets that builder; only the
  // project's own stored preference falls through when it is offline.
  const offlineFallback = params.builderChannel ? null : offlineFallbackChannel(dbMatch);

  return await executeAndReport(params, userId, {
    dbMatch,
    outcome: {
      effectiveTab,
      canonical,
      projectId,
      resolvedProjectPath,
      ptyWorkspaceId,
      eventAdapter,
      eventIntent,
      eventModel,
      eventEffort,
      sessionTitle,
      promptKey,
      promptLabel,
      customPrompt,
      displayPrompt: params.displayPrompt,
      prompt,
      runId,
      runtimeAvailable,
      nowS,
    },
    injectFn,
    ptyBacked,
    projectBusy,
    pinnedChannel,
    offlineFallback,
    isLifecycle,
    projectPath,
    runtimeAvailable,
  });
}
