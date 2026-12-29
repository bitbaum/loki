import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { provisionAgentWorkspace, writeInitialPromptWhenReady } from "@/lib/agent-execution/launch";
import { executor } from "@/lib/agent-execution";
import { listAgentRegistry } from "@/lib/agent-registry";
import { isRuntimeAvailable } from "@/lib/runtime";
import { LAUNCH_PERMISSIONS, resolveLaunchPermission } from "@/lib/permission-level";
import { WORKTREE_GONE } from "@/lib/run-tab";
import { getApiUserId } from "@/lib/session";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { enqueueLaunchAgentCommand } from "@/db/queries/pending-commands";
import { persistProjectRuntimeIfNewer } from "@/db/queries/project-states";
import { stateFile } from "@/lib/agent-config";
import {
  coldStartWorkspaceDir,
  executionAccessErrorBody,
  projectChannelLock,
  resolveQueuedExecution,
  isFleetInfrastructureAllowed,
} from "@/lib/execution-access";
import { workspaceIdFor } from "@/lib/agent-execution/ownership";
import { baseProjectKey, isDerivedRunTab, runLaneOfTab } from "@/lib/run-tab";
import { getRepoWriteToken, lokiKeepsRepo } from "@/lib/github-org-token";
import { redactedErrorText } from "@/lib/secret-redact";
import { getOrgProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { sessionOpenUrl } from "@/lib/dispatch-card";
import { codexModelWarning } from "@/lib/agents/codex";
import { ComputerId, NOT_YOUR_COMPUTER, commandTarget } from "@/lib/machines/command-target";

const LaunchAgentBody = z.object({
  tab: z.string().trim().min(1).max(120),
  dir: z.string().trim().min(1).max(500).optional(),
  agent: z.string().trim().min(1).max(40),
  model: z.string().trim().max(160).optional(),
  name: z.string().trim().max(80).optional(),
  baseBranch: z.string().trim().max(120).optional(),
  effort: z.string().trim().max(20).optional(),
  permission: z.enum(LAUNCH_PERMISSIONS).optional(),
  /** Work in the folder an ended session left behind, instead of a new worktree. */
  worktreeDir: z.string().trim().max(400).optional(),
  initialPrompt: z.string().trim().max(4000).optional(),
  /** Continue the project's last Claude conversation instead of a new one. */
  resume: z.boolean().optional(),
  /** Pin the builder that should run this launch (the terminal launches into
   *  whichever source the user is looking at). Absent → routing decides. */
  channel: z.enum(BUILDER_CHANNELS).optional(),
  /** Which of the account's computers; only with `channel: "local"`. */
  computer: ComputerId,
});

/**
 * Record the state transition the launch just caused, so the dashboard reflects
 * reality immediately instead of waiting for the next runtime observation to
 * re-discover the new tab. Without this, a freshly launched (and actively
 * working) agent shows a gray dot + "Awaiting input", and downstream features
 * that read "is a tab live" (switch-agent, auto-continue) silently no-op.
 *
 * This writes the *display-state* mirror only — never the prompt-queue transport
 * (which would double-deliver against the initial-prompt write). The write is
 * guarded by runtimeObservedAt, so the next genuine observation supersedes it,
 * and isCurrentPromptStale's absent-agent grace self-heals if the launch failed.
 */
async function recordLaunchedState(
  userId: string,
  tab: string,
  agent: string,
  label: string,
): Promise<void> {
  // The authoritative local Control path (readFastState) reads the running
  // prompt from this /tmp sentinel, not the DB — so without it a freshly
  // launched agent shows no "Working" badge even though it just started. Mirror
  // exactly what /api/inject writes (source "inject" → /proc-backed, so
  // isCurrentPromptStale clears it the moment the agent process exits).
  try {
    const nowS = Math.floor(Date.now() / 1000);
    fs.writeFileSync(
      stateFile.prompt(tab),
      JSON.stringify({
        key: "launch",
        label: label.slice(0, 120),
        startedAt: nowS,
        source: "inject",
        adapter: agent,
      }),
    );
  } catch {
    /* best effort — /tmp may be unwritable */
  }

  try {
    const now = new Date();
    await persistProjectRuntimeIfNewer({
      userId,
      projectKey: tab,
      workspaceId: workspaceIdFor(userId, tab),
      tabName: tab,
      agentRunning: true,
      tabOpen: true,
      activeAgents: [agent],
      currentPromptKey: "launch",
      currentPromptLabel: label.slice(0, 120),
      currentPromptStartedAt: now,
      readyAt: null,
      closingAt: null,
      closedAt: null,
      runtimeObservedAt: now,
    });
  } catch {
    /* best effort — never fail the launch on a state-mirror write */
  }
}

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const dataOrResp = await readJsonBody(req, LaunchAgentBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  const { tab, dir, agent, model, initialPrompt, channel, resume, name, baseBranch, effort } =
    dataOrResp;
  const worktreeDir = dataOrResp.worktreeDir || undefined;
  const permission = resolveLaunchPermission({
    tool: agent,
    asked: dataOrResp.permission,
    isOwner: await isFleetInfrastructureAllowed(userId).catch(() => false),
  });
  // A second session of a project is a lane tab ("<project>~<id8>", run-tab.ts).
  // Anything else carrying the reserved separator is not a tab Loki minted.
  if (isDerivedRunTab(tab) && !runLaneOfTab(tab)) {
    return NextResponse.json(
      { error: `Not a session name Loki can open: ${tab}` },
      { status: 400 },
    );
  }
  const registry = listAgentRegistry();
  const exactEntry = registry.find((candidate) => candidate.id === agent);
  if (!exactEntry) {
    return NextResponse.json({ error: `Unknown agent: ${agent}` }, { status: 400 });
  }
  if (isRuntimeAvailable() && !exactEntry.available) {
    return NextResponse.json(
      {
        error:
          exactEntry.availabilityReason ?? `${exactEntry.label} is not available on this machine.`,
      },
      { status: 400 },
    );
  }
  if (!exactEntry.capabilities.tabSwitching) {
    return NextResponse.json(
      { error: `${exactEntry.label} does not support launching into a development tab yet.` },
      { status: 400 },
    );
  }

  if (!isRuntimeAvailable()) {
    const execution = await resolveQueuedExecution(userId, {
      start: true,
      requestedChannel: channel ?? null,
      defaultChannel: "cloud",
    });
    if (!execution.ok) {
      return NextResponse.json(executionAccessErrorBody(execution), { status: execution.status });
    }
    // A builder with no free place is not refused here: the runner makes room
    // or holds the start in line (lib/agent-session-limit), and says which.
    if (execution.channel) {
      const snapshot = await getRuntimeSnapshot(userId, execution.channel).catch(() => null);
      const openTabs = snapshot?.openTabs ?? [];
      if (!resume && openTabs.some((open) => open.toLowerCase() === tab.toLowerCase())) {
        return NextResponse.json(
          {
            error: "That session is already open. Start another session instead of replacing it.",
          },
          { status: 409 },
        );
      }
    }
    const project =
      execution.channel === "cloud" || !dir
        ? (await getOrgProjects(userId)).find(
            (candidate) => candidate.name.toLowerCase() === baseProjectKey(tab).toLowerCase(),
          )
        : undefined;
    const workspace =
      project && projectChannelLock(project) === null
        ? (coldStartWorkspaceDir(project.name, project.gitUrl) ?? dir)
        : dir;
    if (!workspace)
      return NextResponse.json(
        { error: "This project needs a folder or repository." },
        { status: 400 },
      );
    const { computer } = dataOrResp;
    if (computer && execution.channel !== "local")
      return NextResponse.json(
        { error: "That computer is not connected just now. Pick another machine." },
        { status: 409 },
      );
    const target = computer ? await commandTarget(userId, "local", computer) : null;
    if (computer && !target)
      return NextResponse.json({ error: NOT_YOUR_COMPUTER }, { status: 404 });
    const { machines } = await loadLaunchMachines(userId, { eachComputer: Boolean(computer) });
    const targetMachine = machines.find(
      (m) => m.id === execution.channel && (!computer || m.computer === computer),
    );
    const selected = targetMachine?.tools.find((t) => t.id === agent);
    if (
      selected &&
      (selected.state === "out_of_limit" || selected.state === "needs_g" || selected.left === 0)
    ) {
      return NextResponse.json({ error: selected.reason }, { status: 409 });
    }
    const commandId = await enqueueLaunchAgentCommand(userId, {
      tab,
      ...(execution.channel ? { channel: execution.channel } : {}),
      ...(target?.machineId ? { machineId: target.machineId } : {}),
      dir: workspace,
      agent,
      model: model || selected?.modelDefault || undefined,
      initialPrompt,
      ...(name ? { name } : {}),
      ...(baseBranch && !worktreeDir ? { baseBranch } : {}),
      ...(worktreeDir ? { worktreeDir } : {}),
      ...(effort ? { effort } : {}),
      ...(permission ? { permission } : {}),
      ...(resume ? { resume: true } : {}),
    });
    return NextResponse.json({
      ok: true,
      queued: true,
      mode: "queued",
      commandId,
      tab,
      agent,
      openUrl: sessionOpenUrl(tab, execution.channel ?? null),
      runnerConnected: execution.runnerConnected,
      ...(agent === "codex" && codexModelWarning(model)
        ? { warning: codexModelWarning(model) }
        : {}),
    });
  }

  try {
    // Server-side launch runs the agent in a Loki-owned PTY (not a zellij
    // pane): a headless box has no attached zellij client, so the old
    // go-to-tab-name puppeting blocked forever. The owned PTY is viewable in the
    // browser terminal and needs no attached human terminal. See
    // docs/architecture/agent-execution-platform.md (step 3).
    if (!resume && executor.get(workspaceIdFor(userId, tab))) {
      return NextResponse.json(
        {
          error: "That session is already open. Start another session instead of replacing it.",
        },
        { status: 409 },
      );
    }
    let launchDir = dir;
    if (worktreeDir) {
      const { existingWorktree } = await import("@/lib/agent-execution/worktree-workspace");
      const kept = existingWorktree(worktreeDir, tab);
      if (!kept) return NextResponse.json({ error: WORKTREE_GONE }, { status: 409 });
      launchDir = kept;
    } else {
      launchDir ??= await cloneRegisteredProject(userId, tab, Boolean(baseBranch?.trim()));
      if (!launchDir) {
        return NextResponse.json(
          { error: "This project needs a folder or repository." },
          { status: 400 },
        );
      }
      if (baseBranch?.trim()) {
        const { ensureWorktreeWorkspace } =
          await import("@/lib/agent-execution/worktree-workspace");
        launchDir = ensureWorktreeWorkspace(tab, launchDir, `${tab}-local`, baseBranch.trim());
      }
    }
    await provisionAgentWorkspace(userId, {
      projectKey: tab,
      dir: launchDir,
      agent: exactEntry.id,
      model,
      effort,
      permission,
      name,
    });
    const promptText = initialPrompt?.trim();
    await recordLaunchedState(
      userId,
      tab,
      exactEntry.id,
      promptText || `Starting ${exactEntry.label}…`,
    );
    if (promptText) {
      writeInitialPromptWhenReady(userId, tab, promptText);
    }
    return NextResponse.json({
      ok: true,
      tab,
      agent: exactEntry.id,
      openUrl: sessionOpenUrl(tab, null),
      ...(exactEntry.id === "codex" && codexModelWarning(model)
        ? { warning: codexModelWarning(model) }
        : {}),
    });
  } catch (err) {
    const message = redactedErrorText(err);
    return NextResponse.json({ error: `Launch failed: ${message}` }, { status: 500 });
  }
}

/** The same registered repository and checkout reference used by the runner. */
async function cloneRegisteredProject(userId: string, tab: string, forWorktree: boolean) {
  const name = baseProjectKey(tab).toLowerCase();
  const project = (await getOrgProjects(userId)).find((p) => p.name.toLowerCase() === name);
  if (!project?.gitUrl || projectChannelLock(project)) return undefined;
  const dir = coldStartWorkspaceDir(project.name, project.gitUrl);
  if (!dir) return undefined;
  const write = await getRepoWriteToken(userId, {
    lokiKept: lokiKeepsRepo(project.gitUrl, project),
  }).catch(() => null);
  const { ensureBoxWorkspace } = await import("@/lib/agent-execution/box-workspace");
  return ensureBoxWorkspace(
    tab,
    dir,
    { gitUrl: project.gitUrl, token: write?.token ?? null },
    { pull: !forWorktree },
  );
}
