/**
 * What New session needs, built from machine reports. Pure: the route loads
 * the rows; this file never talks to the database.
 */
import { formatViewerDateTime } from "@/lib/dates";
import { sanitizeRunKey } from "@/lib/run-branches";
import type { KeptWorktree } from "@/lib/machine-info";
import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";
import { LOKI_CLOUD_NAME, UNNAMED_COMPUTER } from "@/lib/machine-name";
import { sessionsOfProject } from "@/lib/run-tab";
import type { ProviderInventoryEntry } from "./provider-inventory";
import { extraReportedTools, pickLaunchTool } from "./launch-registry";
import { launchToolsForMachine, type LaunchToolView } from "./launch-tool-state";

export type LaunchMachineId = "cloud" | "local";

export type LaunchMachineView = {
  id: LaunchMachineId;
  /** Which of the person's computers, when they have more than one. */
  computer?: string;
  /** Its short report: open sessions are counted, not named, and the folders
   *  ended sessions left there are not listed. */
  brief?: boolean;
  name: string;
  online: boolean;
  lastSeen: string | null;
  lastSeenLabel: string | null;
  memAvailableMb: number | null;
  memTotalMb: number | null;
  memoryLabel: string | null;
  sessions: string[];
  sessionCount: number;
  readyTools: string[];
  tools: LaunchToolView[];
  extraTools: Array<{ id: string; label: string; install: string }>;
  disabledReason: string | null;
};

export type LaunchProjectView = {
  name: string;
  /** The project's own title, when it has one. */
  title?: string | null;
  dir: string;
  agentPref: string | null;
  /** People use it at a public address. */
  live?: boolean;
  openSessions: string[];
};

/** A worktree an ended session left behind, which a new session can work in. */
export type LaunchWorktreeView = {
  project: string;
  machineId: LaunchMachineId;
  folder: string;
  title: string;
  endedAt: string | null;
  branch?: string | null;
  /** Its last commit: "a1b2c3d fix: …". */
  commit?: string | null;
};

export type LaunchOptions = {
  machines: LaunchMachineView[];
  projects: LaunchProjectView[];
  worktrees: LaunchWorktreeView[];
  /** Whether this account's sessions start at full access (lib/permission-level). */
  ownerDefaults: boolean;
  /** Nobody has started a session on this account yet. */
  firstSession?: boolean;
  recommended: {
    machineId: LaunchMachineId | null;
    toolId: string;
    model: "auto";
    effort: "auto";
    project: string;
  };
};

export type LaunchSnapshot = {
  channel: LaunchMachineId;
  observedAt: Date | string | null;
  providerInventory?: ProviderInventoryEntry[] | null;
  openTabs?: string[] | null;
  machine?: {
    hostname?: string | null;
    memAvailableMb?: number | null;
    memTotalMb?: number | null;
    sessions?: { sessions?: Array<{ tool: string }> } | null;
  } | null;
  panes?: Array<{ agentCli?: string }> | null;
};

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function onlineOf(observedAt: Date | string | null | undefined, now: number): boolean {
  const stamp = iso(observedAt);
  if (!stamp) return false;
  return now - Date.parse(stamp) < RUNNER_OFFLINE_THRESHOLD_MS;
}

function lastSeenLabel(stamp: string | null, online: boolean, timeZone?: string): string | null {
  if (online || !stamp) return online ? null : "never seen";
  return `last seen ${formatViewerDateTime(stamp, timeZone)}`;
}

function memoryLabel(available: number | null, total: number | null): string | null {
  if (available == null && total == null) return null;
  if (available != null && total != null) {
    return `${Math.round(available / 1024)} GB free of ${Math.round(total / 1024)} GB`;
  }
  if (available != null) return `${Math.round(available / 1024)} GB free`;
  return `${Math.round((total ?? 0) / 1024)} GB memory`;
}

export function buildLaunchMachine(input: {
  id: LaunchMachineId;
  snapshot: LaunchSnapshot | null;
  connected: boolean;
  allowed: boolean;
  turnedOn: readonly string[];
  now?: number;
  /** The person's own zone, for the times it says. */
  timeZone?: string;
}): LaunchMachineView {
  const now = input.now ?? Date.now();
  const stamp = iso(input.snapshot?.observedAt ?? null);
  const heartbeat = onlineOf(input.snapshot?.observedAt ?? null, now);
  const online = heartbeat && input.connected;
  const liveTools = [
    ...new Set(
      [
        ...(input.snapshot?.panes ?? []).map((p) => p.agentCli),
        ...(input.snapshot?.machine?.sessions?.sessions ?? []).map((s) => s.tool),
      ].filter((id): id is string => Boolean(id)),
    ),
  ];
  const tools = launchToolsForMachine({
    inventory: input.snapshot?.providerInventory,
    turnedOn: input.turnedOn,
    machineOnline: online,
    liveTools,
    timeZone: input.timeZone,
  });
  const sessions = online ? [...(input.snapshot?.openTabs ?? [])] : [];
  const memAvailableMb =
    typeof input.snapshot?.machine?.memAvailableMb === "number"
      ? input.snapshot.machine.memAvailableMb
      : null;
  const memTotalMb =
    typeof input.snapshot?.machine?.memTotalMb === "number"
      ? input.snapshot.machine.memTotalMb
      : null;
  const name =
    input.id === "cloud"
      ? LOKI_CLOUD_NAME
      : input.snapshot?.machine?.hostname?.trim() || UNNAMED_COMPUTER;
  let disabledReason: string | null = null;
  if (input.id === "cloud" && !input.allowed) {
    disabledReason = "The cloud is for invited accounts during the beta.";
  } else if (!online) {
    disabledReason = lastSeenLabel(stamp, false, input.timeZone);
  }
  return {
    id: input.id,
    name,
    online,
    lastSeen: stamp,
    lastSeenLabel: lastSeenLabel(stamp, online, input.timeZone),
    memAvailableMb,
    memTotalMb,
    memoryLabel: memoryLabel(memAvailableMb, memTotalMb),
    sessions,
    sessionCount: sessions.length,
    readyTools: tools.filter((t) => t.startable).map((t) => t.label),
    tools: tools.map((tool) =>
      tool.models.length && !tool.modelsReadAt && stamp ? { ...tool, modelsReadAt: stamp } : tool,
    ),
    extraTools: extraReportedTools(input.snapshot?.providerInventory?.map((e) => e.id) ?? []),
    disabledReason,
  };
}

/**
 * The kept worktrees a new session can continue in: folders under Loki's
 * worktrees that belong to a session that has ended and that no live session
 * uses, newest first, each folder once.
 */
export function launchWorktrees(
  rows: ReadonlyArray<{
    projectKey: string;
    machine: string;
    folder: string | null;
    title: string | null;
    liveness: string;
    lastActivityAt: string | null;
  }>,
  /** What each machine's disk holds, and the projects to match it to. */
  onDisk: ReadonlyArray<KeptWorktree & { machine: string }> = [],
  projects: readonly string[] = [],
): LaunchWorktreeView[] {
  const inUse = new Set(
    rows.filter((r) => r.liveness === "live_pty" && r.folder).map((r) => r.folder),
  );
  const seen = new Set<string>();
  const fromRows: LaunchWorktreeView[] = rows
    .filter(
      (r) =>
        r.folder &&
        /\/\.loki\/worktrees\/[^/]+\/[^/]+$/.test(r.folder) &&
        r.liveness !== "live_pty" &&
        !inUse.has(r.folder) &&
        (r.machine === "cloud" || r.machine === "local"),
    )
    .sort((a, b) => (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? ""))
    .flatMap((r) => {
      if (seen.has(r.folder!)) return [];
      seen.add(r.folder!);
      return [
        {
          project: r.projectKey,
          machineId: r.machine as LaunchMachineId,
          folder: r.folder!,
          title: r.title?.trim() || "Session with no name",
          endedAt: r.lastActivityAt,
        },
      ];
    });
  // The disk is the truth about which copies exist; a session record only
  // names one.
  const titled = new Map(fromRows.map((w) => [w.folder, w]));
  const byKey = new Map(projects.map((name) => [sanitizeRunKey(name), name]));
  const live = new Set(rows.filter((r) => r.liveness === "live_pty").map((r) => r.folder));
  const disk: LaunchWorktreeView[] = onDisk.flatMap((w) => {
    const project = byKey.get(w.dir) ?? byKey.get(w.dir.replace(/-[0-9a-f]{8}$/, ""));
    if (!project || live.has(w.folder)) return [];
    const known = titled.get(w.folder);
    return [
      {
        project,
        machineId: w.machine as LaunchMachineId,
        folder: w.folder,
        title: known?.title ?? "",
        endedAt: known?.endedAt ?? w.changedAt,
        branch: w.branch ?? null,
        commit: w.commit ?? null,
      },
    ];
  });
  const listed = new Set(disk.map((w) => w.folder));
  return [...disk, ...fromRows.filter((w) => !listed.has(w.folder))].sort((a, b) =>
    (b.endedAt ?? "").localeCompare(a.endedAt ?? ""),
  );
}

export function recommendLaunch(input: {
  machines: readonly LaunchMachineView[];
  projects: readonly LaunchProjectView[];
  activeProject: string | null | undefined;
  preferredChannel: LaunchMachineId | null | undefined;
}): LaunchOptions["recommended"] {
  const open = input.machines.filter((m) => !m.disabledReason);
  const preferred =
    (input.preferredChannel && open.find((m) => m.id === input.preferredChannel)) ||
    open.find((m) => m.tools.some((t) => t.startable && !t.lastResort)) ||
    open[0] ||
    null;
  const project =
    (input.activeProject && input.projects.some((p) => p.name === input.activeProject)
      ? input.activeProject
      : input.projects[0]?.name) ?? "";
  const pref = input.projects.find((p) => p.name === project)?.agentPref ?? null;
  const toolId = preferred
    ? pickLaunchTool(
        preferred.tools.map((t) => ({
          id: t.id,
          ready: t.startable,
          lastResort: t.lastResort,
        })),
        pref,
      )
    : "";
  return {
    machineId: preferred?.id ?? null,
    toolId,
    model: "auto",
    effort: "auto",
    project,
  };
}

export function projectOpenSessions(
  projects: ReadonlyArray<{
    name: string;
    title?: string | null;
    dir: string;
    agentPref: string | null;
    live?: boolean;
  }>,
  openTabs: readonly string[],
): LaunchProjectView[] {
  return projects.map((p) => ({
    ...p,
    openSessions: sessionsOfProject(openTabs, p.name),
  }));
}
