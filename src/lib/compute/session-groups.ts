/**
 * Sessions on a Compute card: real names, ended ones left out, copies of the
 * same work grouped with a count. A process id or a raw uuid is never a name.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PID = /^pid:\d+$/i;

export type GroupableSession = {
  tab: string;
  name: string;
  aiTool: string | null;
  model: string | null;
  state: string;
  line: string;
};

export type GroupedSession = GroupableSession & {
  count: number;
  tabs: string[];
};

/** A name a person can read. Ids, pids and empty labels become "A session". */
export function readableSessionName(name: string, tab: string): string {
  const trimmed = name.trim();
  if (!trimmed || UUID.test(trimmed) || PID.test(trimmed) || UUID.test(tab) || PID.test(tab)) {
    return "A session";
  }
  return trimmed;
}

const ENDED = new Set(["ended", "done", "failed", "stopped"]);

export function isEndedSession(state: string, line: string): boolean {
  if (ENDED.has(state)) return true;
  return /\b(ended|closed|finished)\b/i.test(line);
}

/** Live sessions only, grouped when the same name, tool and state repeat. */
export function groupSessions(rows: readonly GroupableSession[]): GroupedSession[] {
  const groups = new Map<string, GroupedSession>();
  for (const row of rows) {
    if (isEndedSession(row.state, row.line)) continue;
    if (PID.test(row.tab) && (!row.name.trim() || PID.test(row.name))) continue;
    const name = readableSessionName(row.name, row.tab);
    const key = `${name}\0${row.aiTool ?? ""}\0${row.state}\0${row.line}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      existing.tabs.push(row.tab);
    } else {
      groups.set(key, { ...row, name, count: 1, tabs: [row.tab] });
    }
  }
  return [...groups.values()];
}

/** Waiting work: only live sessions that really wait. Ended never wait. */
export function isWaitingSession(state: string, liveness?: string | null): boolean {
  if (liveness && liveness !== "live_pty" && liveness !== "waiting_start") return false;
  return state === "waiting" || state === "queued" || state === "stalled";
}

export function looksLikeId(value: string): boolean {
  return UUID.test(value.trim()) || PID.test(value.trim());
}
