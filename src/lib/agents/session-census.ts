/**
 * Every AI tool session on a machine, as one list (redesign PRD 6.5.1 point
 * 5; items R12.1a, R9.2; G, 11 Dec 2026: Loki should track terminal sessions
 * the way it tracks machines, models and tokens, and match the CLI's list).
 *
 * Two sources, merged here:
 *   - the AI tool's own list where it has one that a program can read
 *     (`claude agents --json`: checked against Claude Code 2.1.332, whose
 *     entries carry id, sessionId, name, cwd, kind, state, startedAt and
 *     sometimes pid and status);
 *   - the running processes of every AI tool (Codex, Grok, Gemini and the
 *     rest have no such list a program can read; a process and its folder is
 *     what is known of their sessions, and is said as that).
 *
 * A session Loki did not start is in the list like any other: that is the
 * point. Pure: the machine gathers, this decides. The same file cleans what
 * arrives on the server (`sanitizeCensus`), so nothing unbounded is stored.
 */
import { SESSION_STATUS_WORDS } from "@/lib/session-status";

/** `ended`: the tool still lists it, and nothing of it runs any more (R74). */
export type CensusState = "working" | "waiting" | "idle" | "ended" | "unknown";

export type ReportedSession = {
  /** The AI tool's id ("claude", "codex", "grok"). */
  tool: string;
  /** The tool's own id for the session; for a bare process, "pid:<n>". */
  id: string;
  name: string | null;
  cwd: string;
  /** The top folder of the checkout or worktree it works in; null when not a repository or not read. */
  worktree: string | null;
  state: CensusState;
  /** Epoch ms; null when the tool does not say. */
  startedAt: number | null;
  pid: number | null;
  /** "cli": the tool's own list. "process": a running process, nothing more known. */
  from: "cli" | "process";
  /** Running Zellij session name when detected via `/proc/<pid>/environ` (Tier 1 live attach). */
  zellijSession?: string | null;
  /** Running Tlonix transparent abduco socket session (`TLONIX_PTY_SESSION`). */
  ptySession?: string | null;
  /** Running inside tmux when detected via `/proc/<pid>/environ`. */
  tmux?: boolean;
};

export type SessionCensus = { readAt: number; sessions: ReportedSession[] };

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Claude's words for a session's state, in Loki's. Anything else is unknown, never a guess. */
function claudeState(state: unknown, status: unknown): CensusState {
  const word =
    `${typeof state === "string" ? state : ""} ${typeof status === "string" ? status : ""}`.toLowerCase();
  if (/\b(working|busy|running)\b/.test(word)) return "working";
  if (/\b(blocked|waiting|needs[-_ ]input)\b/.test(word)) return "waiting";
  if (/\b(idle|done|stopped)\b/.test(word)) return "idle";
  return "unknown";
}

/** What `claude agents --json` printed. Output that is not that list gives none, not an error. */
export function parseClaudeAgents(raw: string): ReportedSession[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { sessions?: unknown })?.sessions)
      ? (parsed as { sessions: unknown[] }).sessions
      : [];
  const out: ReportedSession[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const id = str(e.sessionId, 80) ?? str(e.id, 80);
    const cwd = str(e.cwd, 400);
    if (!id || !cwd) continue;
    out.push({
      tool: "claude",
      id,
      name: str(e.name, 120),
      cwd,
      worktree: null,
      state: claudeState(e.state, e.status),
      startedAt: num(e.startedAt),
      pid: num(e.pid),
      from: "cli",
    });
  }
  return out;
}

/**
 * The tools' own lists and the running processes as one list. A process a
 * list already accounts for (its pid, or the same tool in the same folder)
 * is not listed a second time; every other process is a session of its own.
 */
export function mergeCensus(
  listed: readonly ReportedSession[],
  processes: ReadonlyArray<{
    agentId: string;
    cwd: string;
    pid: number;
    zellijSession?: string | null;
    ptySession?: string | null;
    tmux?: boolean;
  }>,
  worktreeOf: (cwd: string) => string | null = () => null,
): ReportedSession[] {
  // Claude keeps a finished background session in its list as "blocked" for
  // weeks (21 Dec 2026: 35 of them read "Waiting for you"). An entry with no
  // pid, and no process of that tool in its folder that another entry does
  // not account for, is over.
  const claimed = new Set(listed.map((s) => s.pid).filter((p): p is number => p !== null));
  const procByPid = new Map(processes.map((p) => [p.pid, p]));
  const procByKey = new Map(processes.map((p) => [`${p.agentId}\n${p.cwd}`, p]));
  const runsIn = new Set(
    processes.filter((p) => !claimed.has(p.pid)).map((p) => `${p.agentId}\n${p.cwd}`),
  );
  const over = (s: ReportedSession) =>
    s.from === "cli" && s.pid === null && !runsIn.has(`${s.tool}\n${s.cwd}`);
  const out: ReportedSession[] = listed.map((s) => {
    const match =
      (s.pid !== null ? procByPid.get(s.pid) : undefined) ?? procByKey.get(`${s.tool}\n${s.cwd}`);
    const zellijSession = s.zellijSession ?? match?.zellijSession ?? null;
    const ptySession = s.ptySession ?? match?.ptySession ?? null;
    const tmux = Boolean(s.tmux || match?.tmux);
    return {
      ...s,
      worktree: s.worktree ?? worktreeOf(s.cwd),
      state: over(s) ? ("ended" as const) : s.state,
      ...(zellijSession ? { zellijSession } : {}),
      ...(ptySession ? { ptySession } : {}),
      ...(tmux ? { tmux: true } : {}),
    };
  });
  const pids = new Set(out.map((s) => s.pid).filter((p): p is number => p !== null));
  const folders = new Set(out.map((s) => `${s.tool}\n${s.cwd}`));
  for (const p of processes) {
    if (pids.has(p.pid) || folders.has(`${p.agentId}\n${p.cwd}`)) continue;
    // A tool whose own list was read accounts for its sessions itself: its
    // other processes are that tool's helpers and attached windows, not sessions.
    if (listed.some((s) => s.tool === p.agentId)) continue;
    pids.add(p.pid);
    out.push({
      tool: p.agentId,
      id: `pid:${p.pid}`,
      name: null,
      cwd: p.cwd,
      worktree: worktreeOf(p.cwd),
      state: "unknown",
      startedAt: null,
      pid: p.pid,
      from: "process",
      ...(p.zellijSession ? { zellijSession: p.zellijSession } : {}),
      ...(p.ptySession ? { ptySession: p.ptySession } : {}),
      ...(p.tmux ? { tmux: true } : {}),
    });
  }
  return out;
}

/**
 * One writing session per worktree (PRD 6.5.1 point 5). Given where a new
 * session would work, the session that already works there, or null. Two
 * sessions in one folder overwrite each other's files and commits; the
 * second is told the first one's name and offered a worktree of its own.
 * A folder that is no repository is held by its own path.
 */
export function worktreeHolder(
  sessions: readonly ReportedSession[],
  target: { worktree: string | null; cwd: string },
  /** The asking session itself, when it is already in the list. */
  selfId?: string | null,
): ReportedSession | null {
  const key = (s: { worktree: string | null; cwd: string }) => s.worktree ?? s.cwd;
  const wanted = key(target);
  return sessions.find((s) => s.id !== selfId && s.state !== "ended" && key(s) === wanted) ?? null;
}

/** "Heidi's checkout (Claude Code, working) is already working in that folder." */
export function holderSentence(holder: ReportedSession, toolName: string): string {
  const who = holder.name ? `"${holder.name}"` : `A ${toolName} session`;
  return `${who} is already working in ${holder.worktree ?? holder.cwd}. Two sessions in one folder overwrite each other's work: give this one a worktree of its own.`;
}

/**
 * A session that is still present: a running process, a session with a pid,
 * or one the tool reports as working or waiting. Used to list sessions, not
 * to decide whether they are writing files.
 */
export function liveCensusSession(
  s: ReportedSession,
): s is ReportedSession & { state: Exclude<CensusState, "ended"> } {
  if (s.state === "ended") return false;
  if (s.from === "process" || s.pid !== null) return true;
  return s.state === "working" || s.state === "waiting";
}

/**
 * A session that is writing now. Waiting for an answer, idle, or a process
 * whose state was not reported is not working — a pid alone does not mean
 * the session is changing files.
 */
export function workingCensusSession(s: ReportedSession): boolean {
  return s.state === "working";
}

/** Folders more than one working session shares: what the guard would have refused. */
export function sharedWorktrees(
  sessions: readonly ReportedSession[],
): Array<{ worktree: string; sessions: ReportedSession[] }> {
  const by = new Map<string, ReportedSession[]>();
  for (const s of sessions) {
    if (!workingCensusSession(s)) continue;
    const k = s.worktree ?? s.cwd;
    by.set(k, [...(by.get(k) ?? []), s]);
  }
  return [...by.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([worktree, list]) => ({ worktree, sessions: list }));
}

const CENSUS_MAX = 100;
const STATES: readonly CensusState[] = ["working", "waiting", "idle", "ended", "unknown"];

/** What a machine sent, made safe to store: bounded, typed, or null. */
export function sanitizeCensus(raw: unknown): SessionCensus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { readAt?: unknown; sessions?: unknown };
  const readAt = num(r.readAt);
  if (readAt === null || !Array.isArray(r.sessions)) return null;
  const sessions: ReportedSession[] = [];
  for (const entry of r.sessions.slice(0, CENSUS_MAX)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const tool = str(e.tool, 40);
    const id = str(e.id, 80);
    const cwd = str(e.cwd, 400);
    if (!tool || !id || !cwd) continue;
    const zellijSession = str(e.zellijSession, 80);
    const ptySession = str(e.ptySession, 80);
    sessions.push({
      tool,
      id,
      name: str(e.name, 120),
      cwd,
      worktree: str(e.worktree, 400),
      state: STATES.includes(e.state as CensusState) ? (e.state as CensusState) : "unknown",
      startedAt: num(e.startedAt),
      pid: num(e.pid),
      from: e.from === "cli" ? "cli" : "process",
      ...(zellijSession && /^[A-Za-z0-9._-]+$/.test(zellijSession) ? { zellijSession } : {}),
      ...(ptySession && /^[A-Za-z0-9._-]+$/.test(ptySession) ? { ptySession } : {}),
      ...(e.tmux === true ? { tmux: true } : {}),
    });
  }
  return { readAt, sessions };
}

/**
 * "5 sessions: 3 Claude Code, 1 Codex, 1 Grok", for a machine's card. `nameOf`
 * gives a tool's name; a tool it does not know keeps its id.
 */
export function censusLine(census: SessionCensus, nameOf: (tool: string) => string | null): string {
  const open = census.sessions.filter((s) => s.state !== "ended");
  const ended = census.sessions.length - open.length;
  const tail = ended > 0 ? ` · ${ended} ended` : "";
  const n = open.length;
  if (n === 0) return `No AI tool session${tail}`;
  const by = new Map<string, number>();
  for (const s of open) by.set(s.tool, (by.get(s.tool) ?? 0) + 1);
  const parts = [...by.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tool, count]) => `${count} ${nameOf(tool) ?? tool}`);
  return `${n} ${n === 1 ? "session" : "sessions"}: ${parts.join(", ")}${tail}`;
}

/**
 * The project an outside session's folder belongs to: the checkout's own
 * name, also from inside one of its worktrees. A temporary or home folder is
 * no project, and is never shown as one.
 */
export function projectOfFolder(folder: string | null | undefined): string | null {
  if (!folder) return null;
  const root = folder
    .replace(/\\/g, "/")
    .replace(/\/\.(?:claude|loki)\/worktrees\/.*$/, "")
    .replace(/\/+$/, "");
  if (/^(?:\/private)?\/(?:tmp|var|run)(?:\/|$)/.test(root)) return null;
  // "/", "/root", "/home/name", "/Users/name", "C:/Users/name".
  if (/^(?:[A-Za-z]:)?(?:\/(?:root|(?:home|Users)(?:\/[^/]+)?))?$/.test(root)) return null;
  const name = root.split("/").at(-1) ?? "";
  return name && !name.startsWith(".") ? name : null;
}

/** A reported state in words. "Unknown" is said, never dressed up as idle. */
export const CENSUS_STATE: Record<CensusState, string> = {
  working: SESSION_STATUS_WORDS.working,
  waiting: SESSION_STATUS_WORDS["needs-you"],
  idle: SESSION_STATUS_WORDS.idle,
  ended: "Ended",
  unknown: "Open",
};

/**
 * A live AI tool session running outside Loki's managed tabs on a machine:
 * - mode "attach": inside Zellij (live multi-attach, zero restart)
 * - mode "continue": plain terminal like Ghostty/Kitty/Alacritty/WezTerm (continue inside Loki)
 */
export type ExternalSessionSummary = {
  id: string;
  tool: string;
  label: string;
  name: string | null;
  cwd: string;
  repo: string;
  zellijSession: string | null;
  tmux: boolean;
  mode: "attach" | "continue";
  /** Its state in words: a program nobody can read is "Open", not running. */
  words: string;
};

export function summarizeExternalSessions(
  censusSessions: readonly ReportedSession[] | null | undefined,
  openTabs: readonly string[],
  knownZellij: readonly string[] = [],
  nameOf: (tool: string) => string | null = () => null,
): ExternalSessionSummary[] {
  if (!censusSessions?.length) return [];
  const openLower = new Set(openTabs.map((t) => t.toLowerCase()));
  const zellijSet = new Set(knownZellij);
  const out: ExternalSessionSummary[] = [];
  for (const s of censusSessions) {
    if (!liveCensusSession(s)) continue;
    const base = (s.worktree ?? s.cwd).replace(/\/+$/, "").split("/").pop() || s.cwd;
    const zj =
      s.zellijSession && (!zellijSet.size || zellijSet.has(s.zellijSession))
        ? s.zellijSession
        : null;
    const ptyToken = s.ptySession ? `abduco:${s.ptySession}` : null;
    const pty = ptyToken && (!zellijSet.size || zellijSet.has(ptyToken)) ? ptyToken : null;
    const attachToken = zj ?? pty;
    // A check in a temporary folder is no work to continue (2 Jan 2027: "Codex
    // is running on tmp", while the machine's page said Idle).
    if (!attachToken && !projectOfFolder(s.worktree ?? s.cwd)) continue;
    if (!attachToken && openLower.has(base.toLowerCase())) continue;
    out.push({
      id: s.id,
      tool: s.tool,
      label: nameOf(s.tool) ?? s.tool,
      name: s.name,
      cwd: s.cwd,
      repo: base,
      zellijSession: attachToken,
      tmux: Boolean(s.tmux),
      mode: attachToken ? "attach" : "continue",
      words: CENSUS_STATE[s.state],
    });
    if (out.length >= 6) break;
  }
  return out;
}
