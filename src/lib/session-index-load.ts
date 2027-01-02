/**
 * The session index, read from the database (lib/session-index is the pure
 * merge). One loader for the API route, the Terminal's session list, the cap
 * and anything else that asks "which sessions exist".
 */
import { providerLabel } from "@/config/quota-alternatives";
import { formatReset } from "@/lib/tool-state-label";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { toolBudgetAdvice, type SessionBudget } from "@/lib/budget-advice";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { listRunsForSessionIndex } from "@/db/queries/orchestration-runs";
import { listRecentAgentSessions } from "@/db/queries/agent-sessions";
import { getPromptsByRunIds } from "@/db/queries/prompt-history";
import { getUserProjects } from "@/db/queries/user-projects";
import { sessionOpenUrl } from "@/lib/dispatch-card";
import type { BuilderChannel } from "@/lib/constants/statuses";
import {
  RESUMABLE_FOR_MS,
  buildSessionIndex,
  fillMissingFolders,
  type IndexRun,
  type SessionRecord,
} from "@/lib/session-index";
import { providerAuth, providerAuthLabel } from "@/lib/agents/provider-auth";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { taskNotResumeWords } from "@/lib/session-end";
import { sessionActivity, type SessionActivity } from "@/lib/session-activity";
import type { SessionFacts } from "@/lib/session-status";
import { isSameModel } from "@/lib/session-settings";
import { sessionTitleFor } from "@/lib/session-model";
import { looksTruncated, preferFullerTitle } from "@/lib/session-list-display";
import { baseProjectKey } from "@/lib/run-tab";
import { listLevelChanges } from "@/db/queries/control-audit-events";
import { sessionNames } from "@/db/queries/desk";
import type { LaunchPermission } from "@/lib/permission-level";
import { listTakeOvers, listWaitingStarts, type WaitingStart } from "@/db/queries/waiting-starts";
import os from "node:os";
import { projectFoldersByMachine, runFolderOn } from "@/lib/project-folders";
import { toolQuotaOf } from "@/lib/agents/tool-limits";
import { toolPaidBy } from "@/lib/machines/tool-facts";
import { REPORT_LEAD } from "@/lib/task-title";

const HOOK_WINDOW_MS = 24 * 60 * 60 * 1000;

export type SessionIndexRow = SessionRecord & {
  /** signed in | signed out | expires <date> | not installed | off | unknown. */
  providerAuth: string;
  /** The limit will not last until its reset: how much is left and what to do. */
  budget?: SessionBudget | null;
  /**
   * The AI tool by the name a person reads ("Claude Code"). Worked out here,
   * on the server: the list of AI tools reads the machine's files and cannot
   * be loaded in a browser.
   */
  providerName?: string | null;
  /** Where a person opens this session in Loki; null for a session Loki does not own. */
  openUrl: string | null;
  /** "Subscription" or "Your own key"; null when its machine has not said. */
  paidBy?: string | null;
  /** When its AI tool's used-up limit starts again (ISO), while it waits for that. */
  limitBackAt?: string | null;
  engineNotice?: string | null;
  needsPin?: boolean;
  /** The plan item it builds, when it was started for one. */
  prdItem?: string | null;
  activity?: SessionActivity | null;
  /** Its permission level changed while it ran, newest first. */
  levelChanges?: { from: LaunchPermission; to: LaunchPermission; at: string }[];
  /** It is being brought back: why it waits, and the run to cancel. */
  resuming?: { line: string; runId: string | null; commandId?: string | null } | null;
};

type IndexRunRow = Awaited<ReturnType<typeof listRunsForSessionIndex>>[number];
type SnapshotRow = Awaited<ReturnType<typeof getRuntimeSnapshots>>[number];
type HookRow = Awaited<ReturnType<typeof listRecentAgentSessions>>[number];

/** The rows as the pure index reads them. */
function recordsOf(
  snapshots: readonly SnapshotRow[],
  runs: readonly IndexRunRow[],
  hooks: readonly HookRow[],
  folders: ReturnType<typeof projectFoldersByMachine>,
  now: number,
): SessionRecord[] {
  const machineOf = (r: IndexRunRow) =>
    r.payload?.ranOn?.channel ?? r.payload?.oneOffChannel ?? null;
  const indexRuns: IndexRun[] = runs.map((r) => ({
    id: r.id,
    projectKey: r.projectKey ?? "",
    adapter: r.adapter,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt ?? null,
    outcome: r.outcome ?? null,
    sessionTab: r.payload?.sessionTab ?? null,
    channel: machineOf(r),
    model: r.payload?.model ?? null,
    title: r.payload?.sessionTitle ?? null,
    error: r.payload?.error ?? null,
    delivered: Boolean(r.payload?.deliveredAt),
    folder: runFolderOn(
      machineOf(r) ?? "cloud",
      r.projectKey ?? "",
      r.projectPath || r.payload?.projectPath || null,
      folders,
    ),
    lastProgressAt: r.payload?.lastProgressAt ? new Date(r.payload.lastProgressAt) : null,
    prdItem: r.payload?.prdBuild?.item ?? null,
    routeReason: r.payload?.routeReason ?? null,
    routeNotes: r.payload?.routeNotes ?? null,
    branch: r.payload?.branches?.[0] ?? null,
  }));
  return buildSessionIndex({
    snapshots: snapshots.map((s) => ({
      channel: s.channel,
      observedAt: s.observedAt,
      openTabs: s.openTabs,
      panes: s.panes,
      stopped: s.machine?.stopped ?? null,
      ended: s.machine?.ended ?? null,
      warned: s.machine?.warned ?? null,
      worktrees: s.machine?.worktrees ?? null,
      census: s.machine?.sessions ?? null,
    })),
    runs: indexRuns.filter((r) => r.projectKey),
    hookSessions: hooks.map((h) => ({
      sessionId: h.sessionId,
      projectKey: h.projectKey,
      cwd: h.cwd,
      agent: h.agent,
      startedAt: h.startedAt,
      endedAt: h.endedAt,
      updatedAt: h.updatedAt,
    })),
    now,
  });
}

/**
 * What the index says of every open tab, by machine and tab: for the machine
 * pages, which have the same rows at hand and must not decide a second time.
 */
export function indexedStates(
  snapshots: readonly SnapshotRow[],
  runs: readonly IndexRunRow[],
  now: number,
): Map<string, Map<string, SessionFacts>> {
  const byId = new Map(runs.map((run) => [run.id, run]));
  const out = new Map<string, Map<string, SessionFacts>>();
  for (const r of recordsOf(snapshots, runs, [], projectFoldersByMachine([]), now)) {
    if (!r.tab || r.liveness !== "live_pty") continue;
    const tabs = out.get(r.machine) ?? new Map<string, SessionFacts>();
    const activity = sessionActivity(r, r.runId ? (byId.get(r.runId) ?? null) : null, now);
    tabs.set(r.tab.toLowerCase(), {
      state: r.state,
      waitingReason: r.waitingReason,
      activity,
      needsPin: needsPinOf(r, snapshots),
    });
    out.set(r.machine, tabs);
  }
  return out;
}

/** Its sign-in waits for a code the person was given. */
const needsPinOf = (r: SessionRecord, snapshots: readonly SnapshotRow[]): boolean =>
  r.waitingReason === "sign_in" &&
  Boolean(
    snapshots
      .find((s) => s.channel === r.machine)
      ?.panes?.some((p) => p.tab.toLowerCase() === r.tab?.toLowerCase() && p.needsPin),
  );

export async function loadSessionIndex(
  userId: string,
  now = Date.now(),
): Promise<SessionIndexRow[]> {
  const [snapshots, runs, hooks, projects, starts, levels, names, takeOvers, prefs] =
    await Promise.all([
      getRuntimeSnapshots(userId).catch(() => []),
      listRunsForSessionIndex(userId, RESUMABLE_FOR_MS).catch(() => []),
      listRecentAgentSessions(userId, HOOK_WINDOW_MS).catch(() => []),
      getUserProjects(userId).catch(() => []),
      listWaitingStarts(userId, now).catch(() => []),
      listLevelChanges(userId, new Date(now - RESUMABLE_FOR_MS)).catch(() => []),
      sessionNames(userId).catch(() => null),
      listTakeOvers(userId, new Date(now - HOOK_WINDOW_MS), () => null).catch(() => []),
      getUserPreferences(userId).catch(() => null),
    ]);
  const projectFolders = projectFoldersByMachine(projects);
  const foldersOn = (machine: string): Readonly<Record<string, string>> =>
    machine === "cloud" || machine === "local" ? projectFolders[machine] : {};
  const records = recordsOf(snapshots, runs, hooks, projectFolders, now);
  const toolOf = (machine: string, provider: string | null) =>
    snapshots.find((s) => s.channel === machine)?.providerInventory?.find((p) => p.id === provider);
  const authOf = (machine: string, provider: string | null) => {
    if (!provider) return "unknown";
    const entry = toolOf(machine, provider);
    return entry ? providerAuthLabel(providerAuth(entry)) : "unknown";
  };
  /** Whether this session's limit will last until it resets, with numbers (R86). */
  const budgetOf = (r: SessionRecord): SessionBudget | null => {
    if (!r.provider || !r.liveness.startsWith("live")) return null;
    const entry = toolOf(r.machine, r.provider);
    if (!entry?.limits) return null;
    const advice = toolBudgetAdvice(entry, aiToolName(r.provider), r.model, now);
    if (advice.kind !== "warn") return null;
    const run = r.runId ? runsById.get(r.runId) : undefined;
    return {
      line: advice.line,
      model: advice.suggestModel,
      effort: advice.suggestEffort,
      lokiChose: Boolean(
        run?.payload?.routeReason &&
        run.payload.model &&
        isSameModel(r.model ?? undefined, run.payload.model),
      ),
    };
  };
  const limitBackAtOf = (r: SessionRecord): string | null => {
    const entry = r.waitingReason === "limit" ? toolOf(r.machine, r.provider) : undefined;
    const at = entry ? toolQuotaOf(entry, now).resetsAt : null;
    return at && at > now ? new Date(at).toISOString() : null;
  };
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const runFor = (r: SessionRecord) => {
    if (r.runId && runsById.has(r.runId)) return runsById.get(r.runId)!;
    const tab = r.tab?.toLowerCase();
    const byTab = tab
      ? runs.find((run) => run.payload?.sessionTab?.toLowerCase() === tab)
      : undefined;
    if (byTab) return byTab;
    // A launch with no run of its own must not inherit another session's
    // title from the same project (R134 item 12).
    return null;
  };
  const runIds = [
    ...new Set(
      records.map((r) => r.runId ?? runFor(r)?.id).filter((id): id is string => Boolean(id)),
    ),
  ];
  const prompts = await getPromptsByRunIds(userId, runIds).catch(() => new Map());
  const recovered = fillMissingFolders(
    records.map((r) => {
      const run = runFor(r);
      const prompt = run ? prompts.get(run.id) : r.runId ? prompts.get(r.runId) : undefined;
      const fromPrompt = prompt
        ? sessionTitleFor({ request: prompt.customPrompt ?? prompt.resolvedPrompt })
        : undefined;
      // The newest of its runs may be a resume, whose words are Loki's own; an
      // earlier one still has what the person asked for.
      const fromRun = taskNotResumeWords(run?.payload?.sessionTitle) ?? titleOfRuns(r.tab, runs);
      const fromPrd = run?.payload?.prdBuild?.item ? `PRD ${run.payload.prdBuild.item}` : null;
      const fromBranch = run?.payload?.branches?.[0] ?? null;
      // A name the person typed stays. A stored prompt that was cut short
      // may still be recovered; a recovered prompt never replaces a typed name.
      const stored = REPORT_LEAD.test(r.title ?? "") ? null : taskNotResumeWords(r.title);
      const title =
        stored && !looksTruncated(stored)
          ? stored
          : (preferFullerTitle(stored, fromPrompt ?? null) ??
            preferFullerTitle(stored, fromRun) ??
            preferFullerTitle(stored, fromPrd) ??
            preferFullerTitle(stored, fromBranch));
      return {
        ...r,
        runId: r.runId ?? run?.id ?? null,
        title,
        folder:
          [
            r.folder,
            ...[prompt?.projectPath, run?.projectPath].map((f) =>
              runFolderOn(r.machine, r.projectKey, f ?? null, projectFolders),
            ),
          ]
            // "workspace:<name>" is a reference for the builder, not a folder.
            .find((f) => f?.includes("/")) ||
          foldersOn(r.machine)[r.projectKey.toLowerCase()] ||
          // This server's own home is the cloud builder's, no other machine's.
          (r.tab?.toLowerCase() === "loki-home" && r.machine === "cloud" ? os.homedir() : null) ||
          null,
      };
    }),
    projectFolders,
  );
  // A start whose session is not in the list yet gets its own row, so it is
  // never invisible while it waits (R33).
  const known = new Set(recovered.map((r) => r.tab?.toLowerCase()));
  const waiting = starts
    .filter((s) => !known.has(s.tab.toLowerCase()))
    .map((s) => waitingStartRow(s));
  const engineNotice = (r: SessionRecord) => {
    const change = takeOvers.find(
      (item) =>
        item.tab.toLowerCase() === r.tab?.toLowerCase() &&
        item.channel === r.machine &&
        r.provider &&
        item.tool === providerLabel(r.provider) &&
        r.liveness === "live_pty",
    );
    if (!change) return null;
    const until = formatReset(change.until, getActiveTimezone(prefs));
    return `${change.fromTool} is out${until ? ` until ${until}` : ""}, so ${change.tool} continues.`;
  };
  return [...recovered, ...waiting].map((r) => ({
    ...r,
    // The name a person gave it is its name in every list, on every device.
    title: (r.tab && names?.[r.machine === "local" ? "local" : "cloud"][r.tab]) || r.title,
    activity: sessionActivity(r, r.runId ? (runsById.get(r.runId) ?? null) : null, now),
    providerAuth: authOf(r.machine, r.provider),
    budget: budgetOf(r),
    paidBy: toolPaidBy(toolOf(r.machine, r.provider) ?? null),
    limitBackAt: limitBackAtOf(r),
    engineNotice: engineNotice(r),
    needsPin: needsPinOf(r, snapshots),
    prdItem: r.runId ? (runsById.get(r.runId)?.payload?.prdBuild?.item ?? null) : null,
    providerName: r.provider ? aiToolName(r.provider) : null,
    resuming: resumingOf(r, starts),
    levelChanges: levels
      .filter(
        (l) => r.tab && l.tab === r.tab && l.at >= (r.startedAt ? new Date(r.startedAt) : l.at),
      )
      .slice(0, 5)
      .map((l) => ({
        ...(l.meta as { from: LaunchPermission; to: LaunchPermission }),
        at: l.at.toISOString(),
      })),
    openUrl: r.tab
      ? sessionOpenUrl(
          r.tab,
          r.machine === "cloud" ? "cloud" : (r.machine as BuilderChannel),
          r.runId,
        )
      : null,
  }));
}

/** The first real title among one tab's runs, newest first. */
function titleOfRuns(
  tab: string | null,
  runs: Awaited<ReturnType<typeof listRunsForSessionIndex>>,
): string | null {
  if (!tab) return null;
  for (const run of runs) {
    if (run.payload?.sessionTab?.toLowerCase() !== tab.toLowerCase()) continue;
    const title = taskNotResumeWords(run.payload.sessionTitle);
    if (title) return title;
  }
  return null;
}

function waitingStartRow(s: WaitingStart): SessionRecord {
  return {
    id: `waiting:${s.id}`,
    tab: s.tab,
    projectKey: baseProjectKey(s.tab),
    machine: s.channel ?? "cloud",
    folder: null,
    provider: s.agent,
    origin: "loki_pty",
    liveness: "waiting_start",
    state: "queued",
    waitingReason: null,
    title: s.title,
    model: s.model,
    effort: s.effort,
    startedAt: s.askedAt,
    runId: s.runId,
    sessionId: null,
    lastActivityAt: s.askedAt,
    lastOutputAt: null,
    children: null,
    heavyLockSince: null,
    heavyLockWaitSince: null,
    keptOpen: null,
  };
}

/** An open session has nothing to wait for, whatever is still in the queue. */
function resumingOf(
  r: SessionRecord,
  starts: readonly WaitingStart[],
): SessionIndexRow["resuming"] {
  if (!r.tab || (r.liveness !== "ended_resumable" && r.liveness !== "waiting_start")) return null;
  const tab = r.tab.toLowerCase();
  const start = starts.find((s) => s.tab.toLowerCase() === tab);
  if (!start) return null;
  return {
    line: start.line,
    runId: start.starting ? null : start.runId,
    commandId: start.starting ? null : start.id,
  };
}

/** One session by its index id, or by its tab. */
export async function findSession(
  userId: string,
  idOrTab: string,
): Promise<SessionIndexRow | null> {
  const rows = await loadSessionIndex(userId);
  const wanted = idOrTab.toLowerCase();
  return (
    rows.find((r) => r.id.toLowerCase() === wanted) ??
    rows.find((r) => r.tab?.toLowerCase() === wanted) ??
    null
  );
}
