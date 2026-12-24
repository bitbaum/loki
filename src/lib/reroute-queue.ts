import { recordMachineMove } from "@/db/queries/control-audit-events";
import { ensureUserProjectEntityLinks } from "@/db/queries/user-projects";
import { listUnclaimedForChannel, retargetUnclaimedCommand } from "@/db/queries/pending-commands";
import type { DispatchPayload, InjectPayload } from "@/db/schema/pending-commands";
import {
  coldStartWorkspaceDir,
  getExecutionAccess,
  offlineFallbackChannel,
} from "@/lib/execution-access";
import { DEFAULT_ADAPTER_ID } from "@/lib/orchestration";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import { MACHINE_THRESHOLDS } from "@/config/machine-thresholds";
import { enqueueAction } from "@/lib/actions/enqueue-action";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import { builderSlotWaitLine } from "@/lib/execution-status";
import { readSwitchPolicy } from "@/lib/machines/switch-policy-store";
import { projectTitle } from "@/lib/project-display";
import { sessionDisplayTitleOrProject } from "@/lib/session-list-display";
import { projectChannelLock } from "@/lib/execution-access";
import type { MoveStartPayload } from "@/lib/runs/move-start";

export type RerouteResult =
  | { ok: true; rerouted: number; skipped: { projectKey: string; reason: string }[] }
  | { ok: false; status: 403 | 409; error: string };

/**
 * Hand work that is waiting for this computer to the cloud builder — the
 * one-tap way out of a laptop that is shut.
 *
 * The routing rule (execution-access) decides where NEW work goes; this is
 * for rows that were queued before the laptop went away, or by a caller that
 * named the builder. It moves only what the same rule would allow: a project
 * with no locus lock and a cloneable repository, whose row nobody has claimed.
 * The project's stored preference is untouched — the next dispatch asks the
 * rule again, and the chat says where it went.
 *
 * An `inject` row (type into an existing session) becomes a `dispatch` (clone,
 * launch, prompt): the cloud has no session to type into, and a dispatch
 * always lands.
 */
export async function rerouteQueuedToCloud(
  userId: string,
  options: { commandId?: string | null; commandIds?: readonly string[] } = {},
): Promise<RerouteResult> {
  const access = await getExecutionAccess(userId);
  if (!access.cloudBuilderAllowed) {
    return { ok: false, status: 403, error: "The cloud runner is private for this account." };
  }
  if (!access.presence.cloud) {
    return { ok: false, status: 409, error: "The cloud runner is offline too." };
  }
  const [rows, projects] = await Promise.all([
    listUnclaimedForChannel(userId, "local"),
    ensureUserProjectEntityLinks(userId).catch(() => []),
  ]);
  const only = options.commandId ? [options.commandId] : options.commandIds;
  const wanted = only ? rows.filter((r) => only.includes(r.id)) : rows;
  let rerouted = 0;
  const skipped: { projectKey: string; reason: string }[] = [];
  for (const row of wanted) {
    const move = cloudMove(row, projects);
    if (!move.ok) {
      skipped.push({ projectKey: move.projectKey, reason: move.reason });
      continue;
    }
    const moved = await retargetUnclaimedCommand(userId, row.id, "local", {
      type: "dispatch",
      payload: move.next as unknown as Record<string, unknown>,
    });
    if (moved) {
      rerouted++;
      await recordMachineMove(userId, {
        tab: move.next.tab,
        title: moveTitle(move.project, move.payload),
        from: "local",
        to: "cloud",
      });
    } else
      skipped.push({
        projectKey: move.projectKey,
        reason: "the command changed while Loki was moving it",
      });
  }
  return { ok: true, rerouted, skipped };
}

type QueuedRow = Awaited<ReturnType<typeof listUnclaimedForChannel>>[number];
type LinkedProject = Awaited<ReturnType<typeof ensureUserProjectEntityLinks>>[number];
type QueuedPayload = Partial<InjectPayload & DispatchPayload> & {
  machineId?: string;
  /** The computer that took it once and never answered. */
  takenBy?: string;
};

/** What a row waiting for this computer becomes on Loki Cloud, or why it stays. */
function cloudMove(
  row: QueuedRow,
  projects: readonly LinkedProject[],
):
  | {
      ok: true;
      projectKey: string;
      project: LinkedProject;
      payload: QueuedPayload;
      next: DispatchPayload;
    }
  | { ok: false; projectKey: string; reason: string } {
  const payload = row.payload as QueuedPayload;
  const key = payload.projectKey ?? payload.tab ?? "";
  const stays = (reason: string) => ({ ok: false as const, projectKey: key, reason });
  if (payload.machineId) return stays("assigned to a specific computer");
  if (payload.takenBy) return stays("it may have begun on the computer that took it");
  const project =
    projects.find((p) => p.id === payload.projectId) ??
    projects.find((p) => p.name.toLowerCase() === key.toLowerCase());
  if (!project) return stays("not one of your projects");
  if (offlineFallbackChannel(project) !== "cloud")
    return stays("only this computer has this project's files");
  const dir = coldStartWorkspaceDir(project.name, project.gitUrl);
  if (!dir || !payload.prompt || !payload.tab) return stays("nothing the cloud could run");
  if (row.type !== "inject" && row.type !== "dispatch")
    return stays("acts on a session on this computer");
  const next: DispatchPayload = {
    tab: payload.tab,
    channel: "cloud",
    dir,
    agent: payload.agent ?? payload.adapter ?? DEFAULT_ADAPTER_ID,
    prompt: payload.prompt,
    ...(payload.attachments ? { attachments: payload.attachments } : {}),
    ...(payload.model ? { model: payload.model } : {}),
    ...(payload.promptKey ? { promptKey: payload.promptKey } : {}),
    ...(payload.promptLabel ? { promptLabel: payload.promptLabel } : {}),
    ...(payload.projectKey ? { projectKey: payload.projectKey } : {}),
    ...(payload.runId ? { runId: payload.runId } : {}),
    ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
    // Restart the stall clock: the cloud has had this row for no time at
    // all, and must not be blamed for the minutes the laptop ignored it.
    reroutedAt: new Date().toISOString(),
  };
  return { ok: true, projectKey: key, project, payload, next };
}

/**
 * The starts waiting for this computer that Loki Cloud could take now, oldest
 * first: by the same rule that moves them, so nothing is offered that would
 * then be refused. A message into an open session is not a start: it waits for
 * that session, not for the computer.
 */
export async function startsCloudCouldTake(
  userId: string,
): Promise<Array<{ id: string; askedAt: string }>> {
  const access = await getExecutionAccess(userId);
  if (!access.cloudBuilderAllowed || !access.presence.cloud) return [];
  const rows = (await listUnclaimedForChannel(userId, "local")).filter(
    (r) => r.type === "dispatch",
  );
  if (rows.length === 0) return [];
  const [projects, { machines }] = await Promise.all([
    ensureUserProjectEntityLinks(userId).catch(() => []),
    loadLaunchMachines(userId),
  ]);
  const tools = machines.find((m) => m.id === "cloud")?.tools ?? [];
  return rows
    .filter((r) => {
      const move = cloudMove(r, projects);
      // An AI tool that cannot start there would only wait in another place.
      return move.ok && tools.some((t) => t.id === move.next.agent && t.startable);
    })
    .map((r) => ({ id: r.id, askedAt: r.createdAt.toISOString() }));
}

/** What the moved work is called: its session's name, else what was asked. */
function moveTitle(
  project: { name: string; title?: string | null },
  p: { name?: string | null; promptLabel?: string | null },
): string {
  return sessionDisplayTitleOrProject(projectTitle(project), p.name ?? p.promptLabel);
}

type HeldRow = { heldSince?: string; heldLane?: unknown; heldReason?: string; offeredAt?: string };

/**
 * Starts Loki Cloud has held for ten minutes, with this computer free to take
 * them (R76): moved when the switching policy says so, else offered once.
 */
export async function offerHeldStarts(userId: string, now = Date.now()): Promise<number> {
  const rows = (await listUnclaimedForChannel(userId, "cloud")).filter((row) => {
    const p = row.payload as HeldRow;
    const since = Date.parse(p.heldSince ?? "");
    return (
      (row.type === "dispatch" || row.type === "launch_agent") &&
      !p.offeredAt &&
      now - since >= MACHINE_THRESHOLDS.queuedWaitMs
    );
  });
  if (rows.length === 0) return 0;
  const [{ machines }, projects, policy] = await Promise.all([
    loadLaunchMachines(userId),
    ensureUserProjectEntityLinks(userId).catch(() => []),
    readSwitchPolicy(userId),
  ]);
  const here = machines.find((m) => m.id === "local" && m.online);
  if (!here) return 0;
  let offered = 0;
  for (const row of rows) {
    const p = row.payload as DispatchPayload & HeldRow;
    const key = (p.projectKey ?? p.tab.split("~")[0] ?? "").toLowerCase();
    const project = projects.find((x) => x.name.toLowerCase() === key);
    const tool = here.tools.find((t) => t.id === p.agent);
    // Its files are here, nothing ties it to the cloud, and the tool can start.
    if (!project?.dirPath || projectChannelLock(project) === "cloud" || !tool?.startable) continue;
    const mode = policy.machines[here.id] ?? policy.machines[here.name.toLowerCase()] ?? "ask";
    if (mode === "automatic") {
      if ((await moveHeldStart(userId, row.id)).ok) offered++;
      continue;
    }
    const payload: MoveStartPayload = { kind: "move_start", commandId: row.id };
    const minutes = Math.round((now - Date.parse(p.heldSince!)) / 60_000);
    await enqueueAction(
      userId,
      {
        type: ACTION_TYPE.OTHER,
        title: `Start ${projectTitle(project)} on ${here.name} instead`,
        description: `Loki Cloud has held this start for ${minutes} minutes. ${builderSlotWaitLine(
          p.heldLane ?? p.heldReason,
        )} ${here.name} is online, has the project's folder and ${tool.label} is ready there.`,
        reasoning: "Moving it starts the same task now. Leaving it keeps its place in the line.",
        payload,
      },
      { origin: "loki" },
    );
    await retargetUnclaimedCommand(userId, row.id, "cloud", {
      type: row.type,
      payload: { ...(row.payload as object), offeredAt: new Date(now).toISOString() },
    });
    offered++;
  }
  return offered;
}

export async function moveHeldStart(
  userId: string,
  commandId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = (await listUnclaimedForChannel(userId, "cloud")).find((r) => r.id === commandId);
  if (!row) return { ok: false, error: "It has already started, or was cancelled." };
  const p = row.payload as DispatchPayload & HeldRow;
  const key = (p.projectKey ?? p.tab.split("~")[0] ?? "").toLowerCase();
  const projects = await ensureUserProjectEntityLinks(userId).catch(() => []);
  const project = projects.find((x) => x.name.toLowerCase() === key);
  if (!project?.dirPath) return { ok: false, error: "This computer does not have its folder." };
  const { heldSince: _since, heldLane: _lane, heldReason: _why, offeredAt: _offered, ...rest } = p;
  const next = { ...(rest as Record<string, unknown>) };
  for (const k of ["notBefore", "heldFor", "worktreeDir"]) delete next[k];
  const moved = await retargetUnclaimedCommand(userId, row.id, "cloud", {
    type: row.type,
    payload: {
      ...next,
      channel: "local",
      dir: project.dirPath,
      reroutedAt: new Date().toISOString(),
    },
  });
  if (!moved) return { ok: false, error: "It started while Loki was moving it." };
  await recordMachineMove(userId, {
    tab: p.tab,
    title: moveTitle(project, p),
    from: "cloud",
    to: "local",
  });
  return { ok: true };
}
