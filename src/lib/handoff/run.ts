/**
 * Work whose AI tool ran out goes on (R89): read from the machine's heartbeat,
 * decided by lib/handoff/plan, and either started or filed as an approval.
 * Each session and limit is acted on once.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { promptHistory } from "@/db/schema/prompt-history";
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import { insertAlert, listRecentAlertsOfType } from "@/db/queries/alerts";
import { recordMachineMove } from "@/db/queries/control-audit-events";
import { getLatestRunForProjectKey } from "@/db/queries/orchestration-runs";
import { enqueueLaunchAgentCommand, enqueueTabCommand } from "@/db/queries/pending-commands";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { getUserProjects } from "@/db/queries/user-projects";
import { enqueueAction } from "@/lib/actions/enqueue-action";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { toolQuotaOf } from "@/lib/agents/tool-limits";
import { providerLabel } from "@/config/quota-alternatives";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import {
  coldStartWorkspaceDir,
  isFleetInfrastructureAllowed,
  projectChannelLock,
} from "@/lib/execution-access";
import { isPersonTab } from "@/lib/home-terminal";
import { readSwitchPolicy } from "@/lib/machines/switch-policy-store";
import { resolveLaunchPermission } from "@/lib/permission-level";
import { itemIdsIn } from "@/lib/prd/sessions";
import { pushToUser } from "@/lib/push-fanout";
import { baseProjectKey, deriveRunTab } from "@/lib/run-tab";
import { findSession } from "@/lib/session-index-load";
import { taskNotResumeWords, type SessionEnd } from "@/lib/session-end";
import { spokenSessionName } from "@/lib/session-list-display";
import { formatReset } from "@/lib/tool-state-label";
import { isCloneableGitUrl } from "@/lib/git-url";
import { runnerHas } from "@/lib/runner-version";
import { SENDS_WORK_FROM, handoffBranch } from "./branch";
import {
  handoffContext,
  handoffKey,
  planHandoff,
  type HandoffMachine,
  type HandoffPayload,
} from "./plan";
import { getProjectContext } from "@/db/queries/project-context";
import { redactSecrets } from "@/lib/secret-redact";
import { handoffPacket } from "./packet";
import { successorBrief } from "./successor-brief";
import { rememberedOf } from "./remembered";

const TYPE = "session_handoff";
const REMEMBER_MS = 8 * 24 * 60 * 60_000;
/** An older stop is history: the person has seen it under Earlier. */
const FRESH_END_MS = 60 * 60_000;
const handingOff = new Set<string>();

type Stopped = { tab: string; tool: string; at: number; live: boolean };

/** The sessions this heartbeat says stopped at a limit. Pure. */
export function stoppedAtLimit(input: {
  ends: readonly SessionEnd[];
  liveTabs: readonly string[];
  panes: readonly PaneRecord[];
  inventory: readonly ProviderInventoryEntry[];
  now: number;
}): Stopped[] {
  const live = new Set(input.liveTabs.map((t) => t.toLowerCase()));
  const ended = input.ends.flatMap((e): Stopped[] =>
    e.why === "quota" &&
    e.unexpected &&
    !e.resumedAt &&
    e.provider &&
    !live.has(e.tab.toLowerCase()) &&
    input.now - Date.parse(e.at) < FRESH_END_MS
      ? [{ tab: e.tab, tool: e.provider, at: Date.parse(e.at), live: false }]
      : [],
  );
  const waiting = input.panes.flatMap((p): Stopped[] =>
    p.waiting === "limit" && p.agentCli
      ? [{ tab: p.tab, tool: p.agentCli, at: input.now, live: true }]
      : [],
  );
  return [...ended, ...waiting].filter((s) => !isPersonTab(s.tab));
}

async function requestOf(userId: string, tab: string): Promise<string | null> {
  const run = await getLatestRunForProjectKey(userId, tab).catch(() => null);
  if (!run) return null;
  const [row] = await db
    .select({ text: promptHistory.customPrompt })
    .from(promptHistory)
    .where(and(eq(promptHistory.userId, userId), eq(promptHistory.runId, run.id)))
    .orderBy(desc(promptHistory.dispatchedAt))
    .limit(1);
  // A resume is Loki's own message: what counts is the task it quotes.
  return taskNotResumeWords(row?.text);
}

/** The project's folder on that machine, or null when it cannot be there. */
export function projectDirOn(
  channel: "cloud" | "local",
  project: { name: string; dirPath?: string | null; gitUrl?: string | null },
): string | null {
  const lock = projectChannelLock(project);
  if (lock && lock !== channel) return null;
  if (channel === "local" || lock === "cloud") return project.dirPath ?? null;
  return coldStartWorkspaceDir(project.name, project.gitUrl);
}

/** Can this machine send all of a session's work, or is only what was pushed left? */
export function canSendWork(
  project: { gitUrl?: string | null },
  online: boolean | undefined,
  report: { runnerVersion?: string | null } | undefined,
): boolean {
  return (
    online === true &&
    runnerHas(report?.runnerVersion, SENDS_WORK_FROM) &&
    isCloneableGitUrl(project.gitUrl)
  );
}

/** Start the next tool on the work. The runner refuses when it works again. */
export async function startHandoff(
  userId: string,
  handoff: HandoffPayload,
): Promise<{ ok: true; tab: string; commandId: string } | { ok: false; error: string }> {
  const { tab, toTool, fromTool, fromChannel, toChannel } = handoff;
  const [{ machines, snapshots }, projects, isOwner, request, session] = await Promise.all([
    loadLaunchMachines(userId),
    getUserProjects(userId),
    isFleetInfrastructureAllowed(userId).catch(() => false),
    requestOf(userId, tab).catch(() => null),
    findSession(userId, tab).catch(() => null),
  ]);
  const target = machines.find((m) => m.id === toChannel);
  const tool = target?.tools.find((t) => t.id === toTool);
  if (!target?.online || !tool?.startable) {
    return {
      ok: false,
      error: `${providerLabel(toTool)} cannot start on ${target?.name ?? "that machine"} now: ${tool?.reason ?? "the machine is offline."}`,
    };
  }
  const project = projects.find((p) => p.name.toLowerCase() === baseProjectKey(tab).toLowerCase());
  const dir = project
    ? (projectDirOn(toChannel, project) ??
      (projectChannelLock(project) === null
        ? coldStartWorkspaceDir(project.name, project.gitUrl)
        : null))
    : null;
  if (!project || !dir)
    return {
      ok: false,
      error: `${target.name} does not have the folder of ${spokenSessionName(tab)}.`,
    };
  const moves = fromChannel !== toChannel;
  const from = snapshots.find((s) => s.channel === fromChannel);
  const pane = from?.panes?.find((p) => p.tab.toLowerCase() === tab.toLowerCase());
  const branch = pane?.branch ?? session?.branch;
  // Asked a while ago, and its tool answers again: two would do the same work.
  const open = from?.openTabs?.some((t) => t.toLowerCase() === tab.toLowerCase());
  if (moves && open && pane && pane.waiting !== "limit")
    return { ok: false, error: `${spokenSessionName(tab)} is working again, so it stays there.` };
  // Everything in its folder goes along, when that machine is there to send it.
  const sentTo =
    moves && canSendWork(project, machines.find((m) => m.id === fromChannel)?.online, from)
      ? handoffBranch(tab, new Date())
      : null;
  // Another session has this name on the other machine: this one gets its own.
  const taken = snapshots
    .find((s) => s.channel === toChannel)
    ?.openTabs?.some((t) => t.toLowerCase() === tab.toLowerCase());
  const nextTab = moves && taken ? deriveRunTab(project.name, randomUUID()) : tab;
  // Its own copy of the project, should the machine no longer know the session.
  const kept = !moves && session?.folder?.includes("/.loki/worktrees/") ? session.folder : null;
  const permission = resolveLaunchPermission({ tool: toTool, asked: undefined, isOwner });
  const work = {
    request: request ?? session?.title ?? null,
    itemIds: itemIdsIn(request, null),
    moves,
    fromMachineName: machines.find((m) => m.id === fromChannel)?.name ?? "another machine",
    branch,
    sentTo,
    remembered: rememberedOf(userId, tab, fromChannel),
  };
  const context =
    process.env.LOKI_CONTEXT_PACKET === "1"
      ? handoffPacket({
          ...work,
          profile: redactSecrets(
            (await getProjectContext(userId, project.name).catch(() => null)) ?? "",
          ),
          now: Date.now(),
        }).text
      : handoffContext(work);
  const initialPrompt = moves ? successorBrief(context, "", "") : context;
  const commandId = await enqueueLaunchAgentCommand(userId, {
    tab: nextTab,
    channel: toChannel,
    ...(toChannel === "local" && project.machinePref ? { machineId: project.machinePref } : {}),
    dir,
    agent: toTool,
    ...(!moves ? { takeOverFrom: fromTool } : {}),
    handoffFrom: fromTool,
    ...(handoff.until ? { handoffUntil: handoff.until } : {}),
    ...(tool.modelDefault ? { model: tool.modelDefault } : {}),
    ...(kept ? { worktreeDir: kept } : {}),
    ...(session?.title ? { name: session.title } : {}),
    ...(permission ? { permission } : {}),
    initialPrompt,
  }).catch(() => null);
  if (!commandId) return { ok: false, error: "Loki could not queue the session handoff." };
  if (sentTo)
    await enqueueTabCommand(userId, "close_tab", {
      tab,
      channel: fromChannel,
      sendTo: sentTo,
      projectKey: project.name,
    });
  if (moves)
    await recordMachineMove(userId, {
      tab: nextTab,
      title: spokenSessionName(tab, session?.title),
      from: fromChannel,
      to: toChannel,
    });
  return { ok: true, tab: nextTab, commandId };
}

type StoppedWork = {
  userId: string;
  channel: "cloud" | "local";
  ends: readonly SessionEnd[];
  liveTabs: readonly string[];
  panes: readonly PaneRecord[];
  inventory: readonly ProviderInventoryEntry[];
  now?: number;
};

export async function handOffStoppedWork(input: StoppedWork): Promise<void> {
  const key = `${input.userId}:${input.channel}`;
  if (handingOff.has(key)) return;
  handingOff.add(key);
  try {
    await processStoppedWork(input);
  } finally {
    handingOff.delete(key);
  }
}

async function processStoppedWork(input: StoppedWork): Promise<void> {
  const { userId, channel } = input;
  const now = input.now ?? Date.now();
  const stopped = stoppedAtLimit({ ...input, now });
  if (stopped.length === 0) return;
  const before = await listRecentAlertsOfType(userId, TYPE, new Date(now - REMEMBER_MS));
  const done = new Set(before.map((a) => (a.metadata as { key?: string } | null)?.key));
  const resetOf = (tool: string) => {
    const entry = input.inventory.find((e) => e.id === tool);
    return entry ? toolQuotaOf(entry, now).resetsAt : null;
  };
  const due = stopped.filter((s) => !done.has(handoffKey(s.tab, s.tool, resetOf(s.tool), now)));
  if (due.length === 0) return;

  const [{ machines, engineOrder: order }, policy, prefs] = await Promise.all([
    loadLaunchMachines(userId),
    readSwitchPolicy(userId),
    getUserPreferences(userId).catch(() => null),
  ]);
  for (const s of due) {
    const reset = resetOf(s.tool);
    const from = providerLabel(s.tool);
    const name = spokenSessionName(
      s.tab,
      input.ends.find((e) => e.tab.toLowerCase() === s.tab.toLowerCase())?.task ??
        input.panes.find((p) => p.tab.toLowerCase() === s.tab.toLowerCase())?.label,
    );
    const back = formatReset(reset, getActiveTimezone(prefs));
    const plan = planHandoff({
      fromTool: s.tool,
      fromMachine: channel,
      machines: (machines as readonly HandoffMachine[]).map((machine) => ({
        ...machine,
        tools: machine.tools.filter((tool) => order.includes(tool.id)),
      })),
      order,
      policy: {
        ...policy,
        tools: {
          claude: "automatic",
          codex: "automatic",
          gemini: "automatic",
          ...policy.tools,
        },
      },
    });
    const actionUrl = `/terminal?tab=${encodeURIComponent(s.tab)}&source=${channel === "local" ? "machine" : "cloud"}`;
    const ranOut = `${from} ran out of its limit${back ? ` and is back ${back}` : ""}.`;
    const metadata = { key: handoffKey(s.tab, s.tool, reset, now), tab: s.tab, from: s.tool };
    const say = async (title: string, description: string, kept: boolean) => {
      await insertAlert({
        userId,
        type: TYPE,
        severity: "warning",
        title,
        description,
        actionUrl,
        metadata,
        // An approval is its own line in the Inbox; this row only remembers it.
        ...(kept ? {} : { dismissed: true, dismissedAt: new Date(now) }),
      });
      await pushToUser(userId, {
        title,
        body: description,
        url: kept ? actionUrl : "/inbox",
        tag: `handoff:${s.tab}`,
      });
    };

    if (plan.kind === "none") {
      await say(
        `${name} waits: ${from} ran out`,
        `${ranOut} ${plan.why} Connect another AI tool under Compute, or resume it then.`,
        true,
      );
      continue;
    }
    const { target } = plan;
    const payload: HandoffPayload = {
      kind: "session_handoff",
      tab: s.tab,
      fromTool: s.tool,
      fromChannel: channel,
      toTool: target.tool,
      toChannel: target.machine,
      until: reset,
    };
    const what = target.moves
      ? `${target.toolName} goes on with it on ${target.machineName}, with its files, the request and the end of the conversation.`
      : `${target.toolName} goes on with it in the same folder, with the request and the progress so far.`;
    if (plan.kind === "automatic") {
      // Remembered first: a crash in between must not start it twice.
      await say(`${name} will continue with ${target.toolName}`, `${ranOut} ${what}`, true);
      const sent = await startHandoff(userId, payload);
      if (!sent.ok) await say(`${name} was not handed on`, `${ranOut} ${sent.error}`, true);
      continue;
    }
    await enqueueAction(
      userId,
      {
        type: ACTION_TYPE.OTHER,
        title: `Let ${target.toolName} go on with ${name}`,
        description: `${ranOut} ${what} ${
          target.billed ? plan.why : `It uses your ${target.toolName} plan.`
        } ${from} is not started again.`,
        reasoning: plan.why,
        payload,
        expiresAt: reset && reset > now ? new Date(reset) : null,
      },
      { origin: "loki" },
    );
    await say(
      `Let ${target.toolName} go on with ${name}?`,
      `${ranOut} It waits for your yes.`,
      false,
    );
  }
}
