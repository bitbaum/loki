/**
 * The one status model: what each machine, each AI tool on it and each
 * session on it is doing, derived from the runner's heartbeat and from
 * nothing else (redesign PRD 2.1, R1; ENGINEERING-VIEW 1.3).
 *
 * The rules it holds, each with a test in scripts/test/status-model.ts:
 *
 *   - A machine with a fresh heartbeat is never Off. Whether it can take new
 *     work is a second fact (`takesWork`), not a reason to call it Off: a
 *     runner that reports while its channel is down is On and not taking work.
 *   - "Working" means the session printed something within WORKING_WINDOW_MS.
 *     Otherwise it is Idle, with since when. With no output time reported it
 *     is "unknown", never Working by default.
 *   - Waiting on the person (permission, dialog, question, sign-in) outranks
 *     both. Waiting on a background task is Working.
 *   - A value the runner did not report is null and reads "not reported".
 *     Missing is never zero, and a session's AI tool and model are never a
 *     default.
 *   - A machine is named by its own name: its hostname, or Loki Cloud.
 *
 * Pure: rows in, status out. The reader is src/lib/status/read.ts.
 */
import type { Forgotten } from "@/lib/machines/forgotten";
import { diskNow, improveComputer, needLine } from "@/lib/machines/improve";
import type { MachineProfile } from "@/lib/machines/profile";
import type { Strain } from "@/lib/machines/strain";
import type { CleanupRecord } from "@/lib/machines/cleanup-record";
import type { PlatformFacts } from "@/lib/machines/platform-facts";
import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";
import {
  recentStops,
  recentWarnings,
  type StoppedLane,
  type WarnedLane,
} from "@/lib/agent-execution/box-watch";
import { isLegacyMachineId } from "@/lib/machines/identity";
import type { MachineNames } from "@/lib/machine-name";
import { MACHINE_THRESHOLDS } from "@/config/machine-thresholds";
import { suggestionsFor, type MachineFacts, type Suggestion } from "@/lib/machines/suggestions";
import type { MachineSoftware } from "@/lib/machines/software";
import {
  liveCensusSession,
  projectOfFolder,
  sharedWorktrees,
  type SessionCensus,
} from "@/lib/agents/session-census";
import { modelLabel } from "@/lib/claude-transcript";
import type { OpenRunState } from "@/lib/open-run-state";
import { explicitlySignedOut } from "@/lib/agents/provider-words";
import {
  sessionStatusOf as statusOfFacts,
  sessionStatusWords,
  type SessionFacts,
} from "@/lib/session-status";

/** How recently a session must have printed to count as Working (PRD 2.1). */
export const WORKING_WINDOW_MS = 10 * 60_000;

export const LOKI_CLOUD = "Loki Cloud";

export type StatusSnapshot = {
  channel: string;
  observedAt: Date | string | null;
  runnerVersion: string | null;
  machine: {
    hostname?: string | null;
    load1?: number | null;
    memTotalMb?: number | null;
    memAvailableMb?: number | null;
    cpus?: number | null;
    diskTotalMb?: number | null;
    diskFreeMb?: number | null;
    swapTotalMb?: number | null;
    swapFreeMb?: number | null;
    stopped?: StoppedLane[] | null;
    warned?: WarnedLane[] | null;
    gpus?: Array<{ memoryMb: number | null }> | null;
    software?: MachineSoftware | null;
    profile?: MachineProfile | null;
    strain?: Strain;
    forgotten?: Forgotten;
    sessions?: SessionCensus | null;
    lastCleanup?: CleanupRecord | null;
    capacity?: { machine_id: string } | null;
  } | null;
  powerSource: "ac" | "battery" | null;
  panes: Array<{
    tab: string;
    agentCli?: string;
    model?: string;
    label?: string;
    waiting?: string;
    lastOutputAt?: string;
    heavyLockWaitSince?: string;
    /** At its own heavy step, whose output goes to a file. */
    heavyLockSince?: string;
  }>;
  /** Null when the runner sent no inventory. */
  aiTools: Array<{
    id: string;
    label: string;
    installed: boolean;
    auth: "key" | "login" | "none";
    healthy: boolean;
    disabled?: boolean;
    probe?: { ok: boolean; detail: string } | null;
  }> | null;
};

export type SessionStatus = {
  tab: string;
  label: string | null;
  state: "working" | "idle" | "waiting" | "unknown";
  /** Why it waits on the person; null unless `state` is "waiting". */
  waitingFor: "permission" | "dialog" | "question" | "sign_in" | "limit" | null;
  /** Since when it has been in this state, ISO; null when not reported. */
  since: string | null;
  /** From the session itself; null reads "not reported", never a default. */
  aiTool: string | null;
  model: string | null;
  /** The session index's status in words; absent for a session it does not have. */
  words?: string;
  /** Started outside Loki: no screen here, only what the machine lists. */
  outside?: boolean;
  /** For one started outside: the project its folder belongs to, if any. */
  project?: string | null;
};

/**
 * How much of an AI tool is left. One shape wherever tools are listed
 * (redesign PRD 7.9): "out" when a recent run on it hit its limit, with the
 * run's own words; otherwise "unknown". Nothing reads a subscription's
 * remaining share yet, so nothing here ever says "full" or a percentage.
 */
export type AiToolUsage = { state: "out"; note: string } | { state: "unknown" };

export type AiToolStatus = {
  id: string;
  name: string;
  state: "ready" | "signed-out" | "not-installed" | "not-working" | "turned-off" | "unknown";
  usage: AiToolUsage;
};

/** "Out for now", or "Usage unknown": never a number nobody measured. */
export function usageLine(usage: AiToolUsage): string {
  return usage.state === "out" ? "Out for now" : "Usage unknown";
}

export type MachineStatus = {
  channel: string;
  /** Which of the person's computers it is, for a command only it may take;
   *  absent for Loki Cloud and for a runner that sends no id of its own. */
  computer?: string;
  /** Its own name; null when the runner reported none. */
  name: string | null;
  on: boolean;
  /** On and connected, so a new session can start there. */
  takesWork: boolean;
  /** When the runner last reported, ISO; null when it never has. */
  lastSeen: string | null;
  runnerVersion: string | null;
  power: "ac" | "battery" | null;
  /** Null when not reported. */
  load1: number | null;
  memoryFreeMb: number | null;
  memoryTotalMb: number | null;
  cores: number | null;
  /** The disk under the machine's home folder; null when not reported. */
  disk: { totalBytes: number; freeBytes: number } | null;
  /** Null when not reported; a machine with no swap reports a total of 0. */
  swap: { totalBytes: number; usedBytes: number } | null;
  /** Its largest GPU's memory; 0 when it has none; null when not reported. */
  gpuMemoryBytes: number | null;
  /** The tools a job can need, as last read; null when the machine sent no list. */
  software: MachineSoftware | null;
  /** Every AI tool session the machine reports, Loki's or not; null from a runner that does not report it. */
  census: SessionCensus | null;
  /** Sessions the machine stopped itself in the last day, and why. */
  stopped: StoppedLane[];
  /** Sessions the machine warned about for memory, without stopping them. */
  warned: WarnedLane[];
  /** The last cleanup a person confirmed; undefined where Loki cannot clean. */
  lastCleanup?: CleanupRecord | null;
  /** Programs left running that nothing uses; only while the machine is on. */
  forgotten?: Forgotten;
  /** What would make the computer better, in one line (lib/machines/improve). */
  needs: string | null;
  /** What the machine needs, most useful first (lib/machines/suggestions). */
  care: Suggestion[];
  sessions: SessionStatus[];
  /** Null when the machine sent no list; an empty list means it has none. */
  aiTools: AiToolStatus[] | null;
};

const ms = (value: Date | string | null | undefined): number | null => {
  if (!value) return null;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(t) ? t : null;
};
const iso = (t: number | null): string | null => (t === null ? null : new Date(t).toISOString());
const measured = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/**
 * The time of day as the owner reads it. One zone for now: the app has one
 * owner, in Zurich; a zone per account comes with accounts (Part II).
 */
const OWNER_CLOCK = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Zurich",
});
export const ownerClock = (t: number): string => OWNER_CLOCK.format(new Date(t));

const WAITS_ON_PERSON = ["permission", "dialog", "question", "sign_in", "limit"] as const;

export function sessionStatusOf(
  pane: StatusSnapshot["panes"][number],
  now: Date,
  /** AI tool names by id; an id with no name is shown as the runner sent it. */
  names: Readonly<Record<string, string>> = {},
): SessionStatus {
  const base = {
    tab: pane.tab,
    label: pane.label ?? null,
    aiTool: pane.agentCli ? (names[pane.agentCli] ?? pane.agentCli) : null,
    model: pane.model ? modelLabel(pane.model) : null,
  };
  const lastOutput = ms(pane.lastOutputAt);
  const waitingFor = WAITS_ON_PERSON.find((w) => w === pane.waiting) ?? null;
  if (waitingFor) return { ...base, state: "waiting", waitingFor, since: iso(lastOutput) };
  // At a heavy step, or waiting its turn for one: quiet, and still working.
  const queuedSince = ms(pane.heavyLockWaitSince) ?? ms(pane.heavyLockSince);
  if (pane.waiting === "ci" || queuedSince !== null)
    return { ...base, state: "working", waitingFor: null, since: iso(queuedSince ?? lastOutput) };
  if (lastOutput === null) return { ...base, state: "unknown", waitingFor: null, since: null };
  const working = now.getTime() - lastOutput < WORKING_WINDOW_MS;
  return {
    ...base,
    state: working ? "working" : "idle",
    waitingFor: null,
    // Idle since it last printed; Working has no "since" the runner reports.
    since: working ? null : iso(lastOutput),
  };
}

export function aiToolStatusOf(
  tool: NonNullable<StatusSnapshot["aiTools"]>[number],
  /** What the last run that hit this tool's limit said, when one did. */
  outNote?: string | null,
): AiToolStatus {
  const state: AiToolStatus["state"] = tool.disabled
    ? "turned-off"
    : !tool.installed
      ? "not-installed"
      : tool.auth === "none"
        ? tool.probe && !tool.probe.ok && explicitlySignedOut(tool.probe.detail)
          ? "signed-out"
          : "unknown"
        : tool.healthy
          ? "ready"
          : "not-working";
  return {
    id: tool.id,
    name: tool.label,
    state,
    usage: outNote ? { state: "out", note: outNote } : { state: "unknown" },
  };
}

/** The session index's state for a tab (lib/session-index). */
export type IndexedStates = ReadonlyMap<string, SessionFacts>;

/** The index decides; the pane adds its AI tool, model and since when. */
function asIndexed(
  own: SessionStatus,
  facts: SessionFacts,
  lastOutput: string | null,
): SessionStatus {
  const status = statusOfFacts(facts);
  const state: SessionStatus["state"] =
    status === "needs-you"
      ? "waiting"
      : status === "working" || status === "stalled"
        ? "working"
        : "idle";
  return {
    ...own,
    state,
    waitingFor:
      state === "waiting"
        ? (WAITS_ON_PERSON.find((w) => w === facts.waitingReason) ?? "question")
        : null,
    since: state === "working" ? null : lastOutput,
    words: sessionStatusWords(facts),
  };
}

/**
 * Sessions the panes report, plus any census session the panes missed.
 * A pane with no last-output time is "unknown"; the tool's own list can
 * still say it is working, and that is the fact Inbox, Activity and Compute
 * have to share.
 */
export function sessionsOf(
  snapshot: StatusSnapshot,
  now: Date,
  names: Readonly<Record<string, string>> = {},
  /** What the session index says of this machine's tabs, by tab in lower case. */
  indexed: IndexedStates = new Map(),
): SessionStatus[] {
  const fromPanes = snapshot.panes
    .filter((p) => p.agentCli)
    .map((p) => {
      const own = sessionStatusOf(p, now, names);
      const facts = indexed.get(p.tab.toLowerCase());
      return facts ? asIndexed(own, facts, iso(ms(p.lastOutputAt))) : own;
    });
  const census = (snapshot.machine?.sessions?.sessions ?? []).filter(liveCensusSession);
  if (census.length === 0) return fromPanes;

  const used = new Set<number>();
  const merged = fromPanes.map((session) => {
    const hit = census.findIndex((row, i) => {
      if (used.has(i)) return false;
      const name = (row.name ?? "").toLowerCase();
      const id = row.id.toLowerCase();
      return (
        session.tab.toLowerCase() === name ||
        session.tab.toLowerCase() === id ||
        (session.label != null && session.label.toLowerCase() === name)
      );
    });
    if (hit < 0) return session;
    used.add(hit);
    // The index read the same census: its word stands.
    if (session.words) return session;
    const row = census[hit]!;
    if (session.state === "waiting") return session;
    if (row.state === "working" && session.state !== "working") {
      return { ...session, state: "working" as const, since: null };
    }
    if (session.state === "unknown" && row.state !== "unknown") {
      return {
        ...session,
        state: row.state,
        waitingFor: row.state === "waiting" ? ("question" as const) : null,
      };
    }
    return session;
  });

  for (let i = 0; i < census.length; i++) {
    if (used.has(i)) continue;
    const row = census[i]!;
    merged.push({
      tab: row.name ?? row.id,
      label: row.name,
      state: row.state,
      waitingFor: row.state === "waiting" ? "question" : null,
      since: row.startedAt ? new Date(row.startedAt).toISOString() : null,
      aiTool: names[row.tool] ?? row.tool,
      model: null,
      outside: true,
      project: projectOfFolder(row.worktree ?? row.cwd),
    });
  }
  return merged;
}

export function machineStatusOf(
  snapshot: StatusSnapshot,
  input: {
    connected: boolean;
    now: Date;
    aiToolNames?: Readonly<Record<string, string>>;
    /** AI tools a recent run found out of quota: id → the run's words. */
    outOfQuota?: Readonly<Record<string, string>>;
    /** What the session index says of its tabs. */
    indexed?: IndexedStates;
    /** What it is called (lib/machines/names); absent: its own host name. */
    name?: string | null;
    /** What Platform's checks found on this machine; absent for a machine they do not watch. */
    platform?: PlatformFacts | null;
  },
): MachineStatus {
  // The machine's own list names its tools; the caller's names fill the rest.
  const names: Record<string, string> = { ...input.aiToolNames };
  for (const tool of snapshot.aiTools ?? []) names[tool.id] = tool.label;
  const seen = ms(snapshot.observedAt);
  const on = seen !== null && input.now.getTime() - seen < RUNNER_OFFLINE_THRESHOLD_MS;
  const hostname = snapshot.machine?.hostname?.trim() || null;
  const MB = 1024 * 1024;
  const diskTotal = measured(snapshot.machine?.diskTotalMb);
  const diskFree = measured(snapshot.machine?.diskFreeMb);
  const swapTotal = measured(snapshot.machine?.swapTotalMb);
  const swapFree = measured(snapshot.machine?.swapFreeMb);
  const sessions = on ? sessionsOf(snapshot, input.now, names, input.indexed) : [];
  const computer = snapshot.machine?.capacity?.machine_id;
  const status: Omit<MachineStatus, "care"> = {
    channel: snapshot.channel,
    ...(snapshot.channel !== "cloud" && computer && !isLegacyMachineId(computer)
      ? { computer }
      : {}),
    name: input.name ?? (snapshot.channel === "cloud" ? LOKI_CLOUD : hostname),
    on,
    takesWork: on && input.connected,
    lastSeen: iso(seen),
    runnerVersion: snapshot.runnerVersion,
    // What a machine last said about itself is not true of it once it is off.
    power: on ? snapshot.powerSource : null,
    load1: on ? measured(snapshot.machine?.load1) : null,
    memoryFreeMb: on ? measured(snapshot.machine?.memAvailableMb) : null,
    memoryTotalMb: measured(snapshot.machine?.memTotalMb),
    cores: measured(snapshot.machine?.cpus),
    // Disk does not change because the machine went quiet: the last reading
    // stays, and its age is the machine's `lastSeen`.
    disk:
      diskTotal !== null && diskFree !== null && diskTotal > 0
        ? { totalBytes: diskTotal * MB, freeBytes: diskFree * MB }
        : null,
    swap:
      on && swapTotal !== null && swapFree !== null
        ? { totalBytes: swapTotal * MB, usedBytes: Math.max(0, swapTotal - swapFree) * MB }
        : null,
    // Neither changes because the machine went quiet: the last reading
    // stays. A GPU whose memory was not read counts as present, at 1 byte.
    gpuMemoryBytes: Array.isArray(snapshot.machine?.gpus)
      ? Math.max(0, ...snapshot.machine.gpus.map((g) => (g.memoryMb ?? 0) * MB || 1))
      : null,
    software: snapshot.machine?.software ?? null,
    needs: needLine(
      improveComputer(
        snapshot.machine?.profile ?? {},
        snapshot.machine?.strain,
        diskNow(snapshot.machine),
      ),
    ),
    // What a machine last said is not true of it once it is off.
    census: on ? (snapshot.machine?.sessions ?? null) : null,
    stopped: recentStops(snapshot.machine?.stopped ?? [], input.now.getTime()),
    ...(snapshot.machine?.lastCleanup !== undefined
      ? { lastCleanup: snapshot.machine.lastCleanup }
      : {}),
    ...(on && snapshot.machine?.forgotten ? { forgotten: snapshot.machine.forgotten } : {}),
    warned: recentWarnings(snapshot.machine?.warned ?? [], input.now.getTime()),
    sessions,
    aiTools: snapshot.aiTools
      ? snapshot.aiTools.map((t) => aiToolStatusOf(t, input.outOfQuota?.[t.id]))
      : null,
  };
  return {
    ...status,
    care: suggestionsFor(
      machineFactsOf(status, input.now, input.platform),
      input.now.getTime(),
      ownerClock,
    ),
  };
}

/**
 * The machine's readings in the shape the suggestions read. Failed scheduled
 * jobs and the last automatic cleanup come from Platform's checks when they
 * are given. What nothing carries yet (a cleanup plan, what only the owner
 * decides) is empty or null: no suggestion is made from it.
 */
export function machineFactsOf(
  m: Omit<MachineStatus, "care">,
  now: Date,
  /** What Platform's checks found on this machine (lib/machines/platform-facts). */
  platform?: PlatformFacts | null,
): MachineFacts {
  const MB = 1024 * 1024;
  const seen = ms(m.lastSeen);
  return {
    name: m.name ?? "This machine",
    reportsNotConnected: m.on && !m.takesWork,
    sharedFolders: m.census
      ? sharedWorktrees(m.census.sessions).map((w) => ({
          folder: w.worktree,
          sessions: w.sessions.length,
        }))
      : [],
    // A runner that says when it last cleaned up is one that can.
    canClean: m.lastCleanup !== undefined,
    diskTotalBytes: m.disk?.totalBytes ?? null,
    diskFreeBytes: m.disk?.freeBytes ?? null,
    memAvailableBytes: m.memoryFreeMb === null ? null : m.memoryFreeMb * MB,
    swapTotalBytes: m.swap?.totalBytes ?? null,
    swapUsedBytes: m.swap?.usedBytes ?? null,
    load: m.load1,
    cores: m.cores,
    // One reading says nothing about how long load has been high.
    loadHighForMs: null,
    // Silence is a finding only for Loki Cloud, which is meant to be on. A
    // person's own computer that is off is a computer that is off.
    lastHeartbeatAt: !m.on && m.channel === "cloud" ? seen : null,
    heartbeatIntervalMs: !m.on && m.channel === "cloud" ? RUNNER_OFFLINE_THRESHOLD_MS / 3 : null,
    readAt: seen ?? now.getTime(),
    cleanupWouldFreeBytes: null,
    lastCleanup: platform?.lastCleanup ?? null,
    failedUnits: platform?.failedUnits ?? [],
    idleSessions: m.sessions
      .filter((s) => s.state === "idle" && s.since)
      .map((s) => ({ name: s.label ?? s.tab, idleMs: now.getTime() - Date.parse(s.since!) }))
      .filter((s) => s.idleMs >= MACHINE_THRESHOLDS.idleSessionMs),
    ownerDecides: [],
    queuedWaits: 0,
  };
}

const GB = 1024 ** 3;
const gbWords = (bytes: number) =>
  bytes >= 10 * GB ? `${Math.round(bytes / GB)} GB` : `${(bytes / GB).toFixed(1)} GB`;

/** "6.7 GB free of 233 GB", or null when the machine did not report its disk. */
export function diskLine(m: Pick<MachineStatus, "disk">): string | null {
  return m.disk ? `${gbWords(m.disk.freeBytes)} free of ${gbWords(m.disk.totalBytes)}` : null;
}

/** "Swap 72% used", "No swap", or null when not reported. */
export function swapLine(m: Pick<MachineStatus, "swap">): string | null {
  if (!m.swap) return null;
  if (m.swap.totalBytes === 0) return "No swap";
  return `Swap ${Math.round((m.swap.usedBytes / m.swap.totalBytes) * 100)}% used`;
}

/** "8.0 GB used of 12 GB", with the unit, for a labelled meter. */
export function swapMeterLine(m: Pick<MachineStatus, "swap">): string | null {
  if (!m.swap) return null;
  if (m.swap.totalBytes === 0) return "No swap";
  return `${gbWords(m.swap.usedBytes)} used of ${gbWords(m.swap.totalBytes)}`;
}

/** "9.1 GB free of 31 GB", or null when not reported. */
export function memoryLine(
  m: Pick<MachineStatus, "memoryFreeMb" | "memoryTotalMb">,
): string | null {
  if (m.memoryFreeMb === null || m.memoryTotalMb === null) return null;
  const MB = 1024 * 1024;
  return `${gbWords(m.memoryFreeMb * MB)} free of ${gbWords(m.memoryTotalMb * MB)}`;
}

/** A run that has not ended (lib/status/open-runs.ts). */
export type OpenRun = {
  id: string;
  projectKey: string;
  /** Its session, so a run is never counted beside its own session. */
  tab: string;
  title: string | null;
  aiTool: string | null;
  model: string | null;
  machine: string | null;
  channel: string | null;
  state: OpenRunState;
  /** Why it stopped for a person, as its machine said it. */
  blocked: string | null;
  /** When it last reported work, or was handed to its session, ISO. */
  heardAt: string | null;
  startedAt: string;
};

/** A start somebody asked for that no session has taken yet. */
export type QueuedStart = {
  id: string;
  tab: string;
  channel: string | null;
  title: string | null;
  aiTool: string | null;
  model: string | null;
  machine: string | null;
  runId: string | null;
  askedAt: string;
  /** Why it waits, in words. */
  line: string;
};

export type Status = {
  machines: MachineStatus[];
  readAt: string;
  /** Runs that have not ended, newest first. Read through lib/status/work-now. */
  openRuns?: OpenRun[];
  /** Starts that wait their turn. Read through lib/status/work-now. */
  queued?: QueuedStart[];
  /**
   * Who is looking: the owner sees Business and the Private area, a member
   * does not (redesign PRD 4.2, 5.3). Carried here because every menu already
   * reads the status. Absent from an answer that predates it: read as member.
   */
  viewer?: "owner" | "member";
  /** Every machine's name by its id and host name, for what names one that is
   *  not among `machines` (a second computer). Absent from an older answer. */
  names?: MachineNames;
  /** Every computer in the machines table, by machine id. A channel snapshot covers only its latest reporter. */
  computers?: { id: string; name: string; on: boolean }[];
  screens?: { id: string; name: string }[];
};

/** How many machines have something that needs care. */
export function machinesNeedingCare(status: Pick<Status, "machines"> | null): number {
  return (status?.machines ?? []).filter((m) => m.care.length > 0).length;
}

/** "online · disk 96%": the machine's state and its first finding, for a menu line. */
export function machineMenuLine(m: MachineStatus): string {
  const state = !m.on
    ? m.lastSeen
      ? "off"
      : "never connected"
    : m.takesWork
      ? "online"
      : "not connected";
  const finding = m.care[0]?.text
    .split(" · ")[0]
    ?.replace(/ full,.*$/, "")
    .toLowerCase();
  return finding ? `${state} · ${finding}` : state;
}

/** Which kinds of machine can take new work now, from the same model. */
export function presenceOf(status: Pick<Status, "machines">): {
  cloud: boolean;
  local: boolean;
  any: boolean;
} {
  const takes = (channel: string) =>
    status.machines.some((m) => m.channel === channel && m.takesWork);
  const cloud = takes("cloud");
  const local = takes("local");
  return { cloud, local, any: cloud || local };
}

/** A machine whose readings arrive while its live connection is down. */
export const MACHINE_NOT_CONNECTED = "This computer is reporting, but Loki cannot send it work.";

/** Words for a machine's state. One place, so every screen says the same. */
export function machineLine(machine: MachineStatus): string {
  if (!machine.on) return machine.lastSeen ? "Off" : "Never connected";
  // It reports, and nothing sent to it arrives: said as that, not as "on".
  if (!machine.takesWork) return MACHINE_NOT_CONNECTED;
  const working = machine.sessions.filter((s) => s.state === "working").length;
  if (working > 0) return working === 1 ? "Working on 1 session" : `Working on ${working} sessions`;
  return "On";
}

/** Words for a session's state; `ago` is how long, already in words. The
 *  Terminal's own words (lib/session-status), so Compute cannot differ. */
export function sessionLine(session: SessionStatus, ago: string | null): string {
  const words =
    session.words ??
    (session.state === "unknown"
      ? "Open"
      : sessionStatusWords({ state: session.state, waitingReason: session.waitingFor }));
  return session.state === "idle" && ago ? `${words} since ${ago}` : words;
}
