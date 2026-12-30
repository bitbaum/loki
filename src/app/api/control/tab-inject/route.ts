import { sessionEngineOrder } from "@/lib/agents/launch-registry";
import { START_TASK_LIMIT } from "@/lib/terminal/start-task";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import { NextRequest, NextResponse } from "next/server";
import { BUILDER_CHANNELS, type BuilderChannel } from "@/lib/constants/statuses";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import {
  enqueueInjectCommand,
  enqueueDispatchCommand,
  findQueueBlockers,
} from "@/db/queries/pending-commands";
import { getUserProjects } from "@/db/queries/user-projects";
import { getApiUserId } from "@/lib/session";
import { isRuntimeAvailable } from "@/lib/runtime";
import { executor } from "@/lib/agent-execution";
import { workspaceIdFor } from "@/lib/agent-execution/ownership";
import { assembleInjectPrompt } from "@/lib/inject-prompt";
import { AttachmentsField, stageAttachmentsForAgent } from "@/lib/composer-attachments";
import type { AgentImage } from "@/lib/agent-attachments";
import { materializeImages } from "@/lib/agent-attachments-fs";
import {
  coldStartWorkspaceDir,
  executionAccessErrorBody,
  offlineFallbackChannel,
  projectChannelLock,
  requestedDispatchChannel,
  resolveQueuedExecution,
} from "@/lib/execution-access";
import { queuedBehindSentence, rerouteNotice } from "@/lib/dispatch-status";
import { isQueuedForLokiCode } from "@/lib/execution-status";
import {
  DEFAULT_ADAPTER_ID,
  ORCHESTRATION_ADAPTER_IDS,
  ORCH_STATE,
  type AdapterId,
} from "@/lib/orchestration";
import { insertPromptHistory } from "@/db/queries/prompt-history";
import { createOrchestrationRun } from "@/db/queries/orchestration-runs";
import { createOrchestrationEvent } from "@/db/queries/orchestration-events";
import { emitRunEvent } from "@/db/queries/run-events";
import { injectPrompt } from "@/lib/inject-core";
import { sessionOpenUrl } from "@/lib/dispatch-card";
import type { UserProject } from "@/db/schema";
import type { PrdBuildMark } from "@/db/schema/orchestration-runs";
import { isShellTab } from "@/lib/shell-session";
import { isHomeTab } from "@/lib/home-terminal";
import { sessionEndedResponse } from "@/lib/session-ended";
import { tabHasEnded } from "@/lib/runner-tabs";
import { resumeLane, resumeProjectTab } from "@/lib/lane-resume";
import { prdBuildClosing } from "@/lib/project-dispatch-prompt";
import { baseProjectKey, isDerivedRunTab } from "@/lib/run-tab";
import { loadSessionIndex } from "@/lib/session-index-load";
import { planLaneSteer, type LaneSteerPlan } from "@/lib/session-steer";
import { sessionModelFor, sessionTitleFor } from "@/lib/session-model";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { loadMachineNames } from "@/lib/machine-names-load";
import { machineNameFor } from "@/lib/machine-name";
import { machinesWithTab, sessionMachine, whichMachineBody } from "@/lib/session-machine";
import { projectTitle } from "@/lib/project-display";

const Body = z.object({
  prdAgent: z.enum(ORCHESTRATION_ADAPTER_IDS).optional(),
  /** The machine that AI tool was chosen on. */
  prdMachine: z.enum(BUILDER_CHANNELS).optional(),
  tab: z.string().trim().min(1).max(120),
  /** The machine this session is on. Needed when the same name is open on two. */
  channel: z.enum(BUILDER_CHANNELS).optional(),
  prompt: z.string().trim().min(1).max(START_TASK_LIMIT),
  startAgent: z.enum(ORCHESTRATION_ADAPTER_IDS).optional(),
  /** Screenshots and text files staged in the composer — see
   *  lib/composer-attachments for why an image becomes text before it ships. */
  attachments: AttachmentsField,
  /** The model a session started for this prompt runs on (`--model` at spawn;
   *  a live session keeps the one it has). */
  model: z.string().trim().min(1).max(80).optional(),
  /** What the session is called on its tab. */
  title: z.string().trim().min(1).max(80).optional(),
  /** "resume": reopen the tab's ended session in its own work folder. */
  session: z.enum(["resume"]).optional(),
  /** The ended run Resume is reopening, so a reused tab cannot steal it. */
  runId: z.string().uuid().optional(),
  /**
   * The run builds one item of a handed-over PRD (redesign PRD 0A): it ships
   * as a held pull request into `main`, never merges, and if it stops it is resumed by
   * the watchdog instead of being closed (lib/prd-build/watch-run).
   */
  prd: z
    .object({
      slug: z.string().trim().min(1).max(80),
      item: z.string().trim().min(1).max(20),
      step: z.string().trim().max(200).optional(),
      /** The PRD's version the session is started from (R5.8). */
      version: z.string().trim().max(20).optional(),
    })
    .optional(),
});

// Every successful tab-inject dispatch enters the same activity ledger as
// /api/inject (prompt_history + tracked run + orchestration event). Without
// this, work dispatched from the terminal composer / "Send to terminal" was
// invisible in Activity, Control's timeline, recent prompts, and digests —
// the ledger only knew dispatches routed through inject-core. The run is
// closed later by the control poll when the agent's session handoff reports
// ready (closeRunFromSession), identical to inject-core-opened runs.
async function recordTabDispatch(opts: {
  userId: string;
  tab: string;
  project: UserProject | undefined;
  adapter: AdapterId;
  customPrompt: string;
  resolvedPrompt: string;
  promptLabel: string;
  /** The prompt was already written into a live session before this call (pty
   *  write / zellij inject). Stamps deliveredAt at creation so the close path
   *  can read a MISSING stamp as proof the prompt never landed — the queued
   *  path gets the same stamp later, from the runner ack. */
  delivered?: boolean;
  /** The run builds an item of a handed-over PRD. */
  prdBuild?: PrdBuildMark;
}): Promise<string | null> {
  const { userId, tab, project, adapter } = opts;
  const projectId = project?.entityProjectId ?? null;
  const projectKey = project?.name ?? tab;
  const projectPath = project?.dirPath ?? "";

  let runId: string | null = null;
  // A tracked run needs a real project directory for the close signal to find
  // it; a tab with no registered project still gets a prompt_history row so
  // the dispatch is at least auditable.
  if (project?.dirPath) {
    try {
      const run = await createOrchestrationRun({
        userId,
        projectId,
        adapter,
        intent: "custom",
        state: ORCH_STATE.WAITING,
        projectKey,
        projectPath,
        payload: {
          projectId,
          projectKey,
          projectPath,
          ...(opts.delivered ? { deliveredAt: new Date().toISOString() } : {}),
          ...(opts.prdBuild ? { prdBuild: opts.prdBuild } : {}),
        },
      });
      runId = run.id;
      void emitRunEvent(run.id, userId, "dispatched", {
        intent: "custom",
        projectKey,
        promptLabel: opts.promptLabel,
      });
    } catch (err) {
      console.error("[tab-inject] tracked-run create failed:", err);
    }
  }

  insertPromptHistory(userId, {
    projectId,
    projectKey,
    projectPath,
    adapter,
    intent: "custom",
    customPrompt: opts.customPrompt,
    resolvedPrompt: opts.resolvedPrompt,
    // The run opened above, when this tab had a registered project; a
    // project-less tab keeps its auditable prompt row with no run to join.
    runId,
  }).catch((err) => console.error("[tab-inject] db write failed:", err));

  createOrchestrationEvent({
    userId,
    projectId,
    projectKey,
    eventType: "continue_requested",
    source: "api-tab-inject",
    adapter,
    intent: "custom",
    detail: opts.promptLabel,
    happenedAt: new Date(),
  }).catch((err) => console.error("[tab-inject] db write failed:", err));

  return runId;
}

/**
 * A queued task names the open run it waits behind, when it does.
 *
 * On the cloud builder a task for a project whose last run is still open waits
 * its turn: the claim gate (pending-commands fifoEligibilitySql) holds it
 * until that run closes or goes idle, so it is never typed into an agent
 * mid-task. The answer said only `ok`, and a caller took "queued" for "the
 * agent has it". Same fields and sentence as /api/inject (inject-core):
 * findQueueBlockers reads the gate's own predicate, queuedBehindSentence says it.
 */
async function withHold(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const runId = typeof body.runId === "string" ? body.runId : null;
  // A live PTY here waits for nothing; inject-core already said it for its answers.
  if (!runId || body.mode === "pty" || body.waitingOn || body.queuedBehind) return body;
  const blocker = (await findQueueBlockers([runId]).catch(() => new Map())).get(runId);
  if (!blocker) return body;
  return {
    ...body,
    queuedBehind: true,
    waitingOn: {
      runId: blocker.runId,
      label: blocker.label,
      since: blocker.startedAt.toISOString(),
      lastProgressAt: blocker.lastProgressAt?.toISOString() ?? null,
    },
    message: [typeof body.message === "string" ? body.message : null, queuedBehindSentence(blocker)]
      .filter(Boolean)
      .join(" "),
  };
}

/** Tabs that take no prompts at all, whoever asks. */
function refusedTab(tab: string): NextResponse | null {
  // A plain shell takes keys from a signed-in, unlocked person only
  // (tab-inject-raw); a prompt for one was queued here, answered 200, and then
  // refused by the runner, so the caller was told it worked.
  if (isShellTab(tab)) {
    return NextResponse.json(
      { error: "A shell takes keys from its owner's unlocked browser, not prompts." },
      { status: 403 },
    );
  }
  // Nor the home terminal: it is the owner's own Claude. Work for a bot starts
  // a session of its own (POST /api/inject), which the home terminal lists.
  if (isHomeTab(tab)) {
    return NextResponse.json(
      {
        error:
          "The home terminal takes keys from its owner, not prompts. Start a session with POST /api/inject; it appears in the terminal's session list.",
        code: "home-terminal",
      },
      { status: 403 },
    );
  }
  return null;
}

/**
 * Which machine a message is for: named by the caller, or known, never a guess
 * between two sessions of one name (lib/session-machine).
 */
async function placeMessage(
  userId: string,
  tab: string,
  project: UserProject | undefined,
  named: BuilderChannel | undefined,
): Promise<
  | NextResponse
  | { askedChannel: BuilderChannel | undefined; openThere: boolean; movedBy: string | null }
> {
  const openOn = machinesWithTab(
    tab,
    await getRuntimeSnapshots(userId).catch(() => []),
    Date.now(),
  );
  const place = sessionMachine({
    asked: named,
    chosen: project ? requestedDispatchChannel(project) : null,
    open: openOn,
  });
  if (place.kind === "which") {
    const title = projectTitle({ name: tab });
    return NextResponse.json(
      { ...whichMachineBody(title, place.channels, await loadMachineNames(userId)), tab },
      { status: 409 },
    );
  }
  // Files that exist on one machine only win over the caller, and the answer
  // says so. A lane runs where it is open; a project's own tab keeps to the
  // project's setting unless the caller named a machine.
  const lock = named && !openOn.includes(named) ? projectChannelLock(project) : null;
  const askedChannel =
    lock ?? named ?? (!project && place.kind === "on" ? place.channel : undefined);
  return {
    askedChannel,
    openThere: askedChannel !== undefined && openOn.includes(askedChannel),
    movedBy:
      lock && lock !== named
        ? `Its files are on ${machineNameFor(await loadMachineNames(userId), lock)} only, so it runs there.`
        : null,
  };
}

function markPrdBuild(tab: string, prd: z.infer<typeof Body>["prd"]): PrdBuildMark | undefined {
  if (!prd) return undefined;
  return {
    slug: prd.slug,
    tab,
    item: prd.item,
    step: prd.step ?? null,
    prdVersion: prd.version ?? null,
  };
}

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dataOrResp = await readJsonBody(req, Body);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { tab, prompt, attachments: rawAttachments, model: askedModel, title, prd } = dataOrResp;
  const prdBuild = markPrdBuild(tab, prd);
  const refused = refusedTab(tab);
  if (refused) return refused;

  // Stage attachments BEFORE project context is assembled, so the screenshot
  // is part of the task the agent is given rather than a trailer after the
  // conventions block. Images travel with the command as files-to-be; their
  // placeholders become paths where the agent runs (lib/agent-attachments).
  const staged = stageAttachmentsForAgent(prompt, rawAttachments);
  const promptWithAttachments = staged.prompt;
  const attachments = staged.images.length > 0 ? { attachments: staged.images } : {};
  const projects = await getUserProjects(userId);
  const project = projects.find((p) => p.name.toLowerCase() === tab.toLowerCase());
  // An explicit assignment must never type into an unrelated live project tab.
  if (dataOrResp.prdAgent) {
    if (
      !project ||
      !prdBuild ||
      rawAttachments?.length ||
      dataOrResp.session ||
      (askedModel && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(askedModel))
    ) {
      return NextResponse.json(
        { error: "Choose a project, PRD item and valid model ID." },
        { status: 400 },
      );
    }
    const { status, body } = await injectPrompt(
      {
        tab: project.name,
        ...(project.entityProjectId ? { projectId: project.entityProjectId } : {}),
        customPrompt: prompt + "\n\n" + prdBuildClosing(),
        title,
        adapter: dataOrResp.prdAgent,
        builderChannel: dataOrResp.prdMachine,
        model: askedModel,
        session: "fresh",
        freshPrd: prdBuild,
        allowHostedFallback: false,
      },
      userId,
    );
    return NextResponse.json(body, { status });
  }
  if (dataOrResp.startAgent)
    return startSelectedTool(userId, project, staged, {
      agent: dataOrResp.startAgent,
      channel: dataOrResp.channel,
      model: askedModel,
    });
  const adapter: AdapterId =
    project?.agentPref &&
    (ORCHESTRATION_ADAPTER_IDS as readonly string[]).includes(project.agentPref)
      ? (project.agentPref as AdapterId)
      : DEFAULT_ADAPTER_ID;
  const assembled = project?.dirPath
    ? await assembleInjectPrompt({
        userId,
        projectKey: project.name,
        projectPath: project.dirPath,
        projectId: project.entityProjectId ?? null,
        adapter,
        customPrompt: promptWithAttachments,
        model: project.modelPref ?? undefined,
      })
    : null;
  const assembledPrompt = assembled?.ok ? assembled.prompt : promptWithAttachments;
  // A PRD build is told how it ships: a held pull request, never a merge.
  const promptToSend = prdBuild ? `${assembledPrompt}\n\n${prdBuildClosing()}` : assembledPrompt;
  // The LABEL stays the words the human typed. An attachment can add thousands
  // of characters of machine-written description, and labelling the dispatch
  // with the top of that makes every screenshot-driven task read identically
  // in Activity and prompt history.
  const promptLabel = assembled?.ok ? assembled.promptLabel : prompt.slice(0, 40);

  // A Loki-owned PTY agent is driven directly via the executor — no zellij.
  const wsId = workspaceIdFor(userId, tab);
  const wsHandle = isRuntimeAvailable() ? executor.get(wsId) : null;
  if (wsHandle && wsHandle.status !== "exited") {
    const { stateFile, clearHandshakeFiles } = await import("@/lib/agent-config");
    const fs = await import("fs");
    const nowS = Math.floor(Date.now() / 1000);
    fs.writeFileSync(
      stateFile.prompt(tab),
      JSON.stringify({
        key: "custom",
        label: promptLabel,
        startedAt: nowS,
        source: "inject",
        adapter,
      }),
    );
    clearHandshakeFiles(tab);
    // This process IS where the agent runs: write the screenshots here.
    const local = materializeImages(promptToSend, staged.images);
    executor.write(wsId, local.endsWith("\r") ? local : `${local}\r`);
    const runId = await recordTabDispatch({
      userId,
      tab,
      project,
      adapter,
      customPrompt: prompt,
      resolvedPrompt: promptToSend,
      promptLabel,
      delivered: true,
      prdBuild,
    });
    return NextResponse.json({
      ok: true,
      mode: "pty",
      tab,
      openUrl: sessionOpenUrl(tab, null, runId ?? null),
      ...(runId ? { runId } : {}),
    });
  }

  const place = await placeMessage(userId, tab, project, dataOrResp.channel);
  if (place instanceof NextResponse) return place;
  const { askedChannel, openThere, movedBy } = place;

  // No live owned PTY here (cloud host, or local runtime with no session for
  // this tab): queue the self-healing `dispatch` command (launch the agent if
  // none is running → inject → verify) rather than a bare `inject`, which can
  // only reach an agent that already exists. Resolve the project's dir + agent
  // so the runner can cold-start it. Bare inject only when the dir is unknown.
  // Project-aware default: a dirPath-only project (no cloneable repo) can only
  // execute where the directory exists — pin it to the local runner instead of
  // letting the cloud builder invent an empty workspace (BiasLens, 2026-07-14).
  // A registered project with no directory on any machine yet — only a
  // repository — is the inject core's to start: it cold-starts the agent in
  // the folder the builder clones into, picks the builder the project stores,
  // and opens its own tracked run. Queuing a bare `inject` here instead asked
  // the builder to type into an agent that did not exist ("no running agent
  // for 'substrata' on this runner", 2026-10-21), so Send to terminal failed
  // on every repo-only project. One path, shared with /api/inject.
  if (project && !project.dirPath) {
    // It has no folder on a computer yet, so only an open session places it.
    const { status, body } = await sendThroughCore(userId, project, staged, {
      ...(openThere ? { builderChannel: askedChannel } : {}),
    });
    return NextResponse.json(body, { status });
  }

  // A lane tab (Heidi~b1d5bd70) is a session of a project, not a project:
  // deliver to it when it is live, resume it in place when its PTY is gone
  // but its work folder is not, refuse while its agent is asking something,
  // and say `session-ended` only when there is nothing left (session-steer).
  let laneNote: string | null = null;
  // "Resume" on a project's own tab: back where it ended, not a new session.
  if (project && dataOrResp.session === "resume") {
    const resumed = await resumeProjectTab(userId, {
      tab,
      project: project.name,
      projects,
      prompt: promptWithAttachments,
      label: prompt,
      images: staged.images,
      askedModel,
      title: title ?? null,
      channel: dataOrResp.channel,
    });
    if (resumed) return NextResponse.json(resumed.body, { status: resumed.status });
  }
  if (!project && isDerivedRunTab(tab)) {
    const rows = await loadSessionIndex(userId).catch(() => []);
    // Open ones come first in the index, so the live session wins its name.
    const onTab = rows.filter(
      (row) =>
        row.tab?.toLowerCase() === tab.toLowerCase() &&
        (!askedChannel || row.machine === askedChannel),
    );
    const liveOnTab = onTab.find((row) => row.liveness === "live_pty");
    // Resume names the ended run. Falling back to the tab would attach a
    // different live session that reused the name (R134, 15:48).
    const session =
      dataOrResp.session === "resume" && dataOrResp.runId
        ? (rows.find((row) => row.runId === dataOrResp.runId) ?? null)
        : (liveOnTab ?? onTab[0] ?? null);
    if (dataOrResp.session === "resume" && dataOrResp.runId && !session) {
      return NextResponse.json(
        { error: "That session is gone. Open it from Earlier if it is still listed." },
        { status: 409 },
      );
    }
    if (
      dataOrResp.session === "resume" &&
      liveOnTab &&
      session?.runId &&
      liveOnTab.runId &&
      liveOnTab.runId !== session.runId
    ) {
      return NextResponse.json(
        {
          error:
            "That tab is now another session. Open the ended session from Earlier after the live one has closed.",
        },
        { status: 409 },
      );
    }
    const plan = planLaneSteer({
      tab,
      session,
      wantsResume: dataOrResp.session === "resume",
      openUrl: session?.openUrl,
    });
    if (plan.kind === "refuse") return NextResponse.json(plan.body, { status: plan.status });
    // A model named for a live lane goes the same road as a resume: one
    // dispatch that reopens the lane's own conversation on that model when
    // it is idle, then delivers.
    const reopen =
      plan.kind === "deliver" && askedModel && session?.runId && session.provider
        ? ({
            kind: "resume",
            resumeOf: session.runId,
            project: baseProjectKey(tab),
            provider: session.provider,
            machine: session.machine,
          } as const)
        : null;
    if (plan.kind === "resume" || reopen) {
      const resumed = await resumeLane(userId, {
        tab,
        plan: reopen ?? (plan as Extract<LaneSteerPlan, { kind: "resume" }>),
        applyModel: Boolean(reopen),
        projects,
        prompt: prdBuild
          ? `${promptWithAttachments}\n\n${prdBuildClosing()}`
          : promptWithAttachments,
        label: prompt,
        images: staged.images,
        askedModel,
        prdBuild,
        title: title ?? session?.title ?? null,
        model: session?.model ?? null,
        folder: session?.folder ?? null,
      });
      return NextResponse.json(resumed.body, { status: resumed.status });
    }
    if (plan.kind === "deliver" && plan.midTurn) {
      laneNote = "The agent is mid-task; it takes this at its next idle point.";
    }
  } else if (!project) {
    // Any other tab that is no registered project can only be typed into an
    // agent that already runs: there is no folder to start one in.
    if (await tabHasEnded(userId, tab)) return sessionEndedResponse(tab, "send");
  }

  // The project's own builder is off and Loki Cloud can clone it: the
  // work goes where it can start now, as it does from the chat (inject-core).
  // Without the fallback this composer queued for a computer that was shut and
  // answered "dispatch" with nothing else; the row then sat until the reaper
  // closed it an hour later (the owner's laptop was offline from 2026-11-11
  // 07:19, and every project registered from it was still pinned to it).
  const execution = await resolveQueuedExecution(userId, {
    project,
    // A session that is open there is never sent elsewhere. A place to start
    // is a wish: an account without the cloud builder still gets its own computer.
    start: !openThere,
    requestedChannel: openThere ? askedChannel : null,
    ...(askedChannel ? { defaultChannel: askedChannel } : {}),
    offlineFallback: project && !openThere ? offlineFallbackChannel(project) : null,
  });
  if (!execution.ok) {
    // No builder on this account: the inject core keeps the words and tells
    // the operator, so "Saved" is true here too.
    if (project && isQueuedForLokiCode(execution.code)) {
      const { status, body } = await sendThroughCore(userId, project, staged, { adapter });
      return NextResponse.json(body, { status });
    }
    return NextResponse.json(executionAccessErrorBody(execution), { status: execution.status });
  }
  const reroutedFrom = execution.reroutedFrom ?? null;
  const rerouted = rerouteNotice(execution.channel ?? null, reroutedFrom) ?? movedBy;
  // Record BEFORE enqueue so the command payload carries the runId — the
  // runner's ack (submitted/delivered/undelivered) and the queued-dispatch
  // ordering machinery both key on payload.runId.
  const runId = await recordTabDispatch({
    userId,
    tab,
    project,
    adapter,
    customPrompt: prompt,
    resolvedPrompt: promptToSend,
    promptLabel,
    prdBuild,
  });
  if (project?.dirPath) {
    const commandId = await enqueueDispatchCommand(userId, {
      tab,
      ...(execution.channel ? { channel: execution.channel } : {}),
      // On the other builder the project's stored folder is another machine's
      // path; Loki Cloud starts in the folder it clones into.
      dir:
        reroutedFrom || (execution.channel === "cloud" && projectChannelLock(project) === null)
          ? (coldStartWorkspaceDir(project.name, project.gitUrl) ?? project.dirPath)
          : project.dirPath,
      agent: adapter,
      prompt: promptToSend,
      ...attachments,
      promptLabel,
      model: (
        await sessionModelFor(userId, {
          adapter,
          asked: askedModel,
          projectPref: project.modelPref,
          channel: execution.channel ?? null,
        })
      ).model,
      name: sessionTitleFor({ title, request: prompt }),
      // Named by the caller: a live session on another model is reopened on
      // it at its next idle point (the builder holds the command meanwhile).
      ...(askedModel ? { applyModel: true } : {}),
      projectKey: tab,
      ...(runId ? { runId } : {}),
    });
    return NextResponse.json(
      await withHold({
        ok: true,
        mode: "dispatch",
        commandId,
        statusUrl: `/api/control/commands/${commandId}`,
        tab,
        // Which builder has it, and in a sentence when that is not the one the
        // project is set to: nobody should have to guess where their work went.
        ...(execution.channel ? { channel: execution.channel } : {}),
        runnerConnected: execution.runnerConnected,
        ...(reroutedFrom ? { reroutedFrom } : {}),
        ...(rerouted ? { message: rerouted } : {}),
        openUrl: sessionOpenUrl(tab, execution.channel ?? null, runId ?? null),
        ...(runId ? { runId } : {}),
      }),
    );
  }

  const commandId = await enqueueInjectCommand(userId, {
    tab,
    ...(execution.channel ? { channel: execution.channel } : {}),
    prompt: promptToSend,
    ...attachments,
    promptKey: "",
    promptLabel,
    adapter,
    ...(runId ? { runId } : {}),
  });
  return NextResponse.json(
    await withHold({
      ok: true,
      mode: "queued",
      commandId,
      // Whether the builder took it is read here; a refusal there is not a 200.
      statusUrl: `/api/control/commands/${commandId}`,
      ...(laneNote ? { message: laneNote, deliversAt: "next-idle" } : {}),
      tab,
      openUrl: sessionOpenUrl(tab, execution.channel ?? null, runId ?? null),
      ...(runId ? { runId } : {}),
    }),
  );
}

async function startSelectedTool(
  userId: string,
  project: UserProject | undefined,
  staged: { prompt: string; images: AgentImage[] },
  asked: { agent: AdapterId; channel?: BuilderChannel; model?: string },
) {
  if (!project || !asked.channel) {
    return NextResponse.json({ error: "Choose a project and machine to start." }, { status: 400 });
  }
  if (!sessionEngineOrder().includes(asked.agent))
    return NextResponse.json({ error: "Choose an AI tool from the list." }, { status: 400 });
  const { machines } = await loadLaunchMachines(userId);
  const lock = projectChannelLock(project);
  if (lock && lock !== asked.channel) {
    return NextResponse.json(
      {
        error:
          lock === "cloud"
            ? "This project's files are only on Loki Cloud."
            : "This project's files are only on your computer.",
      },
      { status: 409 },
    );
  }
  const channel = asked.channel;
  const machine = machines.find((m) => m.id === channel);
  const selected = machine?.tools.find((t) => t.id === asked.agent);
  if (!selected?.startable || machine?.disabledReason || selected.left === 0) {
    return NextResponse.json(
      { error: machine?.disabledReason ?? selected?.reason ?? "This AI tool is not ready." },
      { status: 409 },
    );
  }
  if (
    asked.model &&
    !selected.models.includes(asked.model) &&
    asked.model !== selected.modelDefault
  ) {
    return NextResponse.json(
      { error: "That model is no longer offered. Pick a model again." },
      { status: 409 },
    );
  }
  const { status, body } = await sendThroughCore(userId, project, staged, {
    adapter: asked.agent,
    builderChannel: channel,
    model: asked.model ?? selected.modelDefault ?? undefined,
    session: "fresh",
    allowHostedFallback: false,
  });
  return NextResponse.json(body, { status });
}

/** What was typed here, sent by the inject core: it picks the builder and opens
 *  the run, and keeps the words when a person at Loki has to start it. */
async function sendThroughCore(
  userId: string,
  project: UserProject,
  staged: { prompt: string; images: AgentImage[] },
  where: Pick<
    Parameters<typeof injectPrompt>[0],
    "adapter" | "builderChannel" | "model" | "session" | "allowHostedFallback"
  > = {},
) {
  const { status, body } = await injectPrompt(
    {
      tab: project.name,
      ...(project.entityProjectId ? { projectId: project.entityProjectId } : {}),
      customPrompt: staged.prompt,
      ...(staged.images.length > 0 ? { attachments: staged.images } : {}),
      ...where,
      forLoki: "save-and-tell",
    },
    userId,
  );
  return { status, body: status === 200 ? await withHold(body) : body };
}
