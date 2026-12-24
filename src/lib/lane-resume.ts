/**
 * Resuming a lane in place, for whoever needs it: the person (tab-inject) and
 * the watchdog of a handed-over PRD (lib/prd-build/watch-run). One function,
 * so a resume started by a machine is the same resume a person gets.
 */
import { loadSessionIndex } from "@/lib/session-index-load";
import { enqueueDispatchCommand } from "@/db/queries/pending-commands";
import { listWaitingStarts } from "@/db/queries/waiting-starts";
import { insertPromptHistory } from "@/db/queries/prompt-history";
import { createOrchestrationRun } from "@/db/queries/orchestration-runs";
import { emitRunEvent } from "@/db/queries/run-events";
import { coldStartWorkspaceDir } from "@/lib/execution-access";
import { ORCHESTRATION_ADAPTER_IDS, ORCH_STATE, type AdapterId } from "@/lib/orchestration";
import { sessionOpenUrl } from "@/lib/dispatch-card";
import { sessionEndedBody } from "@/lib/session-ended";
import { taskNotResumeWords } from "@/lib/session-end";
import { sessionModelFor, sessionTitleFor } from "@/lib/session-model";
import { projectTitle } from "@/lib/project-display";
import type { LaneSteerPlan } from "@/lib/session-steer";
import type { AgentImage } from "@/lib/agent-attachments";
import type { UserProject } from "@/db/schema";
import type { PrdBuildMark } from "@/db/schema/orchestration-runs";
import type { RunnerChannel } from "@/db/schema/pending-commands";

/**
 * Resume a lane in place: a new tracked run in the SAME lane (same tab, same
 * work folder, same conversation), queued for the builder that has the
 * folder. The builder answers `session-ended` if the folder is gone.
 */
export async function resumeLane(
  userId: string,
  input: {
    tab: string;
    plan: Extract<LaneSteerPlan, { kind: "resume" }>;
    projects: UserProject[];
    prompt: string;
    label: string;
    images: AgentImage[];
    askedModel?: string;
    title: string | null;
    model: string | null;
    /** The ended session's own folder. Resume never opens a different worktree. */
    folder?: string | null;
    /** The lane is live: reopen it on the asked model at its next idle point. */
    applyModel?: boolean;
    /** The run builds an item of a handed-over PRD; carried onto the new run. */
    prdBuild?: PrdBuildMark;
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { tab, plan } = input;
  const project = input.projects.find((p) => p.name.toLowerCase() === plan.project.toLowerCase());
  const dir =
    input.folder?.trim() ||
    (project ? (project.dirPath ?? coldStartWorkspaceDir(project.name, project.gitUrl)) : null);
  if (!project || !dir) return { status: 409, body: sessionEndedBody(tab, "send") };
  // The same AI tool as the ended run, or nothing: another one would open the
  // folder without its conversation (R134, 15:48).
  if (!(ORCHESTRATION_ADAPTER_IDS as readonly string[]).includes(plan.provider))
    return {
      status: 409,
      body: {
        error: `Loki cannot start ${plan.provider || "the AI tool this session ran on"} again. Start a new session in its folder instead.`,
      },
    };
  // Asked twice for the same thing: one start, not two on the same branch.
  const waiting = (await listWaitingStarts(userId).catch(() => [])).find(
    (w) => w.resume && w.tab.toLowerCase() === tab.toLowerCase() && w.prompt === input.prompt,
  );
  if (waiting)
    return {
      status: 409,
      body: { error: `This session is already being resumed. ${waiting.line}` },
    };
  const adapter = plan.provider as AdapterId;
  const channel = (plan.machine === "local" ? "local" : "cloud") as RunnerChannel;
  // A resumed conversation keeps its model unless the caller names another.
  const model =
    (await sessionModelFor(userId, { adapter, asked: input.askedModel ?? input.model, channel }))
      .model ?? undefined;
  const sessionTitle = sessionTitleFor({ title: input.title, request: input.label });
  // Loki wrote the message, not the person: Activity says what was resumed.
  const byLoki = taskNotResumeWords(input.label) !== input.label.trim();
  const promptLabel = byLoki
    ? `Resume ${sessionTitle ?? projectTitle(project)}`.slice(0, 80)
    : input.label.slice(0, 40);
  const projectId = project.entityProjectId ?? null;
  const run = await createOrchestrationRun({
    userId,
    projectId,
    adapter,
    intent: "custom",
    state: ORCH_STATE.WAITING,
    projectKey: project.name,
    projectPath: dir,
    payload: {
      projectId,
      projectKey: project.name,
      projectPath: dir,
      sessionTab: tab,
      // Where it runs: without it an ended session of a person's own computer
      // was listed as the cloud builder's, with the cloud builder's folder.
      oneOffChannel: channel,
      ...(plan.resumeOf ? { resumeOf: plan.resumeOf } : {}),
      ...(model ? { model } : {}),
      ...(sessionTitle ? { sessionTitle } : {}),
      ...(input.prdBuild ? { prdBuild: input.prdBuild } : {}),
    },
  });
  void emitRunEvent(run.id, userId, "dispatched", {
    intent: "custom",
    projectKey: project.name,
    promptLabel,
  });
  insertPromptHistory(userId, {
    projectId,
    projectKey: project.name,
    projectPath: dir,
    adapter,
    intent: "custom",
    customPrompt: input.label,
    resolvedPrompt: input.prompt,
    sender: input.prdBuild || byLoki ? "loki" : "person",
    how: "sent",
    runId: run.id,
  }).catch((err) => console.error("[lane-resume] db write failed:", err));
  const commandId = await enqueueDispatchCommand(userId, {
    tab,
    channel,
    dir,
    agent: adapter,
    prompt: input.prompt,
    ...(input.images.length > 0 ? { attachments: input.images } : {}),
    promptLabel,
    ...(model ? { model } : {}),
    ...(sessionTitle ? { name: sessionTitle } : {}),
    projectKey: project.name,
    runId: run.id,
    resume: true,
    ...(plan.resumeOf ? { resumeOf: plan.resumeOf } : {}),
    ...(input.applyModel ? { applyModel: true } : {}),
  });
  return {
    status: 200,
    body: {
      ok: true,
      mode: input.applyModel ? "model-change" : "resume",
      message: input.applyModel
        ? `The session is reopened on ${model ?? "the asked model"} at its next idle point, in its own conversation; the prompt is delivered then.`
        : "The session is being reopened in its own work folder; the prompt is delivered when it is up.",
      commandId,
      statusUrl: `/api/control/commands/${commandId}`,
      tab,
      channel,
      runId: run.id,
      resumeOf: plan.resumeOf,
      openUrl: sessionOpenUrl(tab, channel, run.id),
    },
  };
}

/**
 * "Resume" on a project's own tab (not a lane): back into the folder and
 * conversation it ended in, with the AI tool it ran on. It used to be an
 * ordinary send, which started a new conversation in the main checkout
 * (R134-14). Null when the tab is live: the prompt is then delivered to it.
 */
export async function resumeProjectTab(
  userId: string,
  input: Omit<Parameters<typeof resumeLane>[1], "plan" | "folder" | "model"> & {
    project: string;
    /** Only the session on this machine; absent, whichever there is. */
    channel?: RunnerChannel;
  },
): Promise<{ status: number; body: Record<string, unknown> } | null> {
  const { project, channel, ...rest } = input;
  const rows = (await loadSessionIndex(userId).catch(() => [])).filter(
    (row) =>
      row.tab?.toLowerCase() === input.tab.toLowerCase() && (!channel || row.machine === channel),
  );
  if (rows.some((row) => row.liveness === "live_pty")) return null;
  const ended = rows.find((row) => row.liveness === "ended_resumable");
  if (!ended?.provider) {
    return {
      status: 409,
      body: {
        error: ended
          ? "Loki does not know which AI tool this session ran on, so it cannot reopen it. Start a new session in its folder."
          : "That session is gone. Start a new one.",
      },
    };
  }
  return resumeLane(userId, {
    ...rest,
    plan: {
      kind: "resume",
      resumeOf: ended.runId ?? "",
      project,
      provider: ended.provider,
      machine: ended.machine,
    },
    title: rest.title ?? ended.title ?? null,
    model: ended.model ?? null,
    folder: ended.folder,
  });
}
