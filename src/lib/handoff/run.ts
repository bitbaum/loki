/**
 * Work whose AI tool ran out goes on (R89): read from the machine's heartbeat,
 * decided by lib/handoff/plan, and either started or filed as an approval.
 * Each session and limit is acted on once.
 */
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { promptHistory } from "@/db/schema/prompt-history";
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import { insertAlert, listRecentAlertsOfType } from "@/db/queries/alerts";
import { getLatestRunForProjectKey } from "@/db/queries/orchestration-runs";
import { enqueueLaunchAgentCommand } from "@/db/queries/pending-commands";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { getUserProjects } from "@/db/queries/user-projects";
import { enqueueAction } from "@/lib/actions/enqueue-action";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { toolQuotaOf } from "@/lib/agents/tool-limits";
import { providerLabel } from "@/config/quota-alternatives";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import { coldStartWorkspaceDir, isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { isPersonTab } from "@/lib/home-terminal";
import { readSwitchPolicy } from "@/lib/machines/switch-policy-store";
import { resolveLaunchPermission } from "@/lib/permission-level";
import { itemIdsIn } from "@/lib/prd/sessions";
import { preferredProviderOrder, parseProviderOrder } from "@/lib/provider-switch";
import { pushToUser } from "@/lib/push-fanout";
import { baseProjectKey } from "@/lib/run-tab";
import { taskNotResumeWords, type SessionEnd } from "@/lib/session-end";
import { spokenSessionName } from "@/lib/session-list-display";
import { formatReset } from "@/lib/tool-state-label";
import {
  handoffContext,
  handoffKey,
  planHandoff,
  type HandoffMachine,
  type HandoffPayload,
} from "./plan";

const TYPE = "session_handoff";
const REMEMBER_MS = 8 * 24 * 60 * 60_000;
/** An older stop is history: the person has seen it under Earlier. */
const FRESH_END_MS = 60 * 60_000;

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
  // Two things must agree before an open session is touched: its own screen
  // and the tool's limits as the machine read them.
  const out = new Set(
    input.inventory.filter((e) => toolQuotaOf(e, input.now).out).map((e) => e.id as string),
  );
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
    p.waiting === "limit" && p.agentCli && out.has(p.agentCli)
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

/** Start the next tool on the work. The runner refuses when it works again. */
export async function startHandoff(
  userId: string,
  handoff: HandoffPayload,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { tab, toTool, fromTool, fromChannel, toChannel } = handoff;
  const [{ machines, snapshots }, projects, isOwner, request] = await Promise.all([
    loadLaunchMachines(userId),
    getUserProjects(userId),
    isFleetInfrastructureAllowed(userId).catch(() => false),
    requestOf(userId, tab).catch(() => null),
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
    ? (project.dirPath ?? coldStartWorkspaceDir(project.name, project.gitUrl))
    : null;
  if (!project || !dir)
    return { ok: false, error: `Loki does not know the folder of ${spokenSessionName(tab)}.` };
  const moves = fromChannel !== toChannel;
  const from = snapshots.find((s) => s.channel === fromChannel);
  const branch = from?.panes?.find((p) => p.tab === tab)?.branch;
  const permission = resolveLaunchPermission({ tool: toTool, asked: undefined, isOwner });
  await enqueueLaunchAgentCommand(userId, {
    tab,
    channel: toChannel,
    dir,
    agent: toTool,
    takeOverFrom: fromTool,
    ...(moves && branch ? { baseBranch: branch } : {}),
    ...(permission ? { permission } : {}),
    initialPrompt: handoffContext({
      request,
      itemIds: itemIdsIn(request, null),
      moves,
      fromMachineName: machines.find((m) => m.id === fromChannel)?.name ?? "another machine",
    }),
  });
  return { ok: true };
}

export async function handOffStoppedWork(input: {
  userId: string;
  channel: "cloud" | "local";
  ends: readonly SessionEnd[];
  liveTabs: readonly string[];
  panes: readonly PaneRecord[];
  inventory: readonly ProviderInventoryEntry[];
  now?: number;
}): Promise<void> {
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

  const [{ machines }, policy, prefs] = await Promise.all([
    loadLaunchMachines(userId),
    readSwitchPolicy(userId),
    getUserPreferences(userId).catch(() => null),
  ]);
  const order = preferredProviderOrder(parseProviderOrder(prefs?.agentOrder ?? null));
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
      machines: machines as readonly HandoffMachine[],
      order,
      policy,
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
    };
    const what = target.moves
      ? `${target.toolName} goes on with it on ${target.machineName}, from what was pushed.`
      : `${target.toolName} goes on with it in the same folder, with the request and the progress so far.`;
    if (plan.kind === "automatic") {
      // Remembered first: a crash in between must not start it twice.
      await say(`${name} goes on with ${target.toolName}`, `${ranOut} ${what}`, true);
      const sent = await startHandoff(userId, payload);
      if (!sent.ok) await say(`${name} was not handed on`, `${ranOut} ${sent.error}`, true);
      continue;
    }
    await enqueueAction(
      userId,
      {
        type: ACTION_TYPE.OTHER,
        title: `Let ${target.toolName} go on with ${name}`,
        description: `${ranOut} ${what} It uses your ${target.toolName} plan; ${from} is not started again.`,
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
