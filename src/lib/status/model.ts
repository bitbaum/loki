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
import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";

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
  }>;
  /** Null when the runner sent no inventory. */
  aiTools: Array<{
    id: string;
    label: string;
    installed: boolean;
    auth: "key" | "login" | "none";
    healthy: boolean;
    disabled?: boolean;
  }> | null;
};

export type SessionStatus = {
  tab: string;
  label: string | null;
  state: "working" | "idle" | "waiting" | "unknown";
  /** Why it waits on the person; null unless `state` is "waiting". */
  waitingFor: "permission" | "dialog" | "question" | "sign_in" | null;
  /** Since when it has been in this state, ISO; null when not reported. */
  since: string | null;
  /** From the session itself; null reads "not reported", never a default. */
  aiTool: string | null;
  model: string | null;
};

export type AiToolStatus = {
  id: string;
  name: string;
  state: "ready" | "signed-out" | "not-installed" | "not-working" | "turned-off";
};

export type MachineStatus = {
  channel: string;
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

const WAITS_ON_PERSON = ["permission", "dialog", "question", "sign_in"] as const;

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
    model: pane.model ?? null,
  };
  const lastOutput = ms(pane.lastOutputAt);
  const waitingFor = WAITS_ON_PERSON.find((w) => w === pane.waiting) ?? null;
  if (waitingFor) return { ...base, state: "waiting", waitingFor, since: iso(lastOutput) };
  // Waiting its turn for a heavy step prints nothing and is still working.
  const queuedSince = ms(pane.heavyLockWaitSince);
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

export function aiToolStatusOf(tool: NonNullable<StatusSnapshot["aiTools"]>[number]): AiToolStatus {
  const state: AiToolStatus["state"] = tool.disabled
    ? "turned-off"
    : !tool.installed
      ? "not-installed"
      : tool.auth === "none"
        ? "signed-out"
        : tool.healthy
          ? "ready"
          : "not-working";
  return { id: tool.id, name: tool.label, state };
}

export function machineStatusOf(
  snapshot: StatusSnapshot,
  input: { connected: boolean; now: Date; aiToolNames?: Readonly<Record<string, string>> },
): MachineStatus {
  // The machine's own list names its tools; the caller's names fill the rest.
  const names: Record<string, string> = { ...input.aiToolNames };
  for (const tool of snapshot.aiTools ?? []) names[tool.id] = tool.label;
  const seen = ms(snapshot.observedAt);
  const on = seen !== null && input.now.getTime() - seen < RUNNER_OFFLINE_THRESHOLD_MS;
  const hostname = snapshot.machine?.hostname?.trim() || null;
  return {
    channel: snapshot.channel,
    name: snapshot.channel === "cloud" ? LOKI_CLOUD : hostname,
    on,
    takesWork: on && input.connected,
    lastSeen: iso(seen),
    runnerVersion: snapshot.runnerVersion,
    // What a machine last said about itself is not true of it once it is off.
    power: on ? snapshot.powerSource : null,
    load1: on ? measured(snapshot.machine?.load1) : null,
    memoryFreeMb: on ? measured(snapshot.machine?.memAvailableMb) : null,
    memoryTotalMb: measured(snapshot.machine?.memTotalMb),
    sessions: on
      ? snapshot.panes.filter((p) => p.agentCli).map((p) => sessionStatusOf(p, input.now, names))
      : [],
    aiTools: snapshot.aiTools ? snapshot.aiTools.map(aiToolStatusOf) : null,
  };
}

export type Status = { machines: MachineStatus[]; readAt: string };

/** Words for a machine's state. One place, so every screen says the same. */
export function machineLine(machine: MachineStatus): string {
  if (!machine.on) return machine.lastSeen ? "Off" : "Never connected";
  if (!machine.takesWork) return "On, not taking new work";
  const working = machine.sessions.filter((s) => s.state === "working").length;
  if (working > 0) return working === 1 ? "Working on 1 session" : `Working on ${working} sessions`;
  return "On";
}

/** Words for a session's state; `ago` is how long, already in words. */
export function sessionLine(session: SessionStatus, ago: string | null): string {
  if (session.state === "waiting") {
    return session.waitingFor === "permission"
      ? "Asking for permission"
      : session.waitingFor === "sign_in"
        ? "Needs a sign-in"
        : "Waiting for your answer";
  }
  if (session.state === "working") return "Working";
  if (session.state === "idle") return ago ? `Idle since ${ago}` : "Idle";
  return "State not reported";
}
