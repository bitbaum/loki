/**
 * A project's sessions, as its Sessions tab lists them (redesign PRD 6.4,
 * item R9): each with what it was for, its true state, its AI tool, its
 * model, the machine by its own name, and when. From the one session index;
 * nothing here is a default: an AI tool or a model that was not recorded
 * says so.
 */
import { modelLabel } from "@/lib/claude-transcript";
import { baseProjectKey } from "@/lib/run-tab";
import { machineNameFor, type MachineNames } from "@/lib/machine-name";
import type { SessionActivity } from "@/lib/session-activity";
import type { SessionRecord } from "@/lib/session-index";
import { stoppedLaneShort } from "@/lib/agent-execution/box-watch";
import { SESSION_DISPLAY_TZ, type SessionEnd, type SessionEndWhy } from "@/lib/session-end";
import { humanSessionTitle, untitledSessionTitle } from "@/lib/session-list-display";
import { sessionStatusOf, sessionStatusWords, type SessionStatus } from "@/lib/session-status";

/** The AI tools by the id a session records, as a person names them. */
export const AI_TOOL_NAMES: Readonly<Record<string, string>> = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini",
  grok: "Grok Build",
  cursor: "Cursor",
  agent: "Cursor",
  opencode: "OpenCode",
  hermes: "Hermes",
};

export type ProjectSessionRow = {
  id: string;
  /** The project it works in, as the index records it. */
  project: string;
  /** What the session was for, in the few words the Terminal's lists use. */
  name: string;
  /** The Terminal's own words ("Working", "Waiting for your approval"), and
   *  for a quiet one how long: "Idle for 40 min". */
  state: string;
  tone: "working" | "attention" | "quiet" | "bad";
  /** "Claude Code · fable · g-latitudee7470". */
  where: string;
  /** "now", "12 min ago", "Wed 21:45"; empty where the state says it. */
  when: string;
  /** Why it is over, in a few words, when that was recorded. */
  why: string | null;
  live: boolean;
  /** Where it opens in the Terminal; null when it cannot be opened. */
  href: string | null;
  /** How many sessions this row stands for (foldRepeats). */
  times: number;
};

/** Why a session is over, short enough for a row; the Terminal has the whole sentence. */
const END_SHORT: Record<SessionEndWhy, string | null> = {
  "over-memory": "used too much memory",
  "not-answering": "stopped answering",
  "builder-at-limit": "its machine ran out of memory",
  reaper: "its container was gone",
  idle: "nobody used it for hours",
  crash: "stopped unexpectedly",
  quota: "the AI tool ran out of usage",
  exit: null,
  "runner-restart": "the builder restarted",
  "app-closed": "Loki Desktop was closed",
  closed: null,
};

function endShort(end: Pick<SessionEnd, "why" | "outOfMemory"> | null | undefined): string | null {
  if (!end) return null;
  return end.outOfMemory ? "ran out of memory" : END_SHORT[end.why];
}

const TONE: Record<SessionStatus, ProjectSessionRow["tone"]> = {
  "needs-you": "attention",
  stalled: "attention",
  working: "working",
  failed: "bad",
  queued: "quiet",
  done: "quiet",
  idle: "quiet",
};

/** Quiet for less than this is between two answers, not idle. */
const IDLE_FROM_MS = 90_000;

function minutesOrHours(ms: number): string {
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  if (ms < 48 * 3_600_000) return `${Math.round(ms / 3_600_000)} h`;
  return `${Math.round(ms / (24 * 3_600_000))} days`;
}

/** How long an open session has had nothing to do, or null. */
function idleFor(s: SessionInput, now: number): string | null {
  if (s.liveness !== "live_pty" || s.state !== "idle") return null;
  const ms = now - Date.parse(s.lastActivityAt ?? "");
  return ms >= IDLE_FROM_MS ? `Idle for ${minutesOrHours(ms)}` : null;
}

function whenWords(iso: string | null, now: number, live: boolean, timeZone: string): string {
  if (!iso) return "time not recorded";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "time not recorded";
  const ms = Math.max(0, now - t);
  if (live && ms < 90_000) return "now";
  if (ms < 24 * 3_600_000) return `${minutesOrHours(ms)} ago`;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(t));
}

type SessionInput = Pick<
  SessionRecord,
  | "id"
  | "tab"
  | "projectKey"
  | "machine"
  | "provider"
  | "model"
  | "title"
  | "state"
  | "liveness"
  | "lastActivityAt"
  | "stopped"
  | "ended"
  | "waitingReason"
> &
  Partial<Pick<SessionRecord, "branch">> & {
    openUrl?: string | null;
    activity?: SessionActivity | null;
  };

function toRow(
  s: SessionInput,
  input: {
    aiToolNames: Readonly<Record<string, string>>;
    machineNames: MachineNames;
    now: number;
    timeZone?: string;
  },
): ProjectSessionRow {
  const timeZone = input.timeZone ?? SESSION_DISPLAY_TZ;
  const live = s.liveness === "live_pty";
  const ended = !live && s.state !== "done" && s.state !== "failed" && s.state !== "queued";
  const idle = idleFor(s, input.now);
  const aiTool = s.provider
    ? (input.aiToolNames[s.provider] ?? s.provider)
    : "AI tool not recorded";
  return {
    id: s.id,
    project: s.projectKey,
    // Without a title it is called by its branch, as in the Terminal.
    name: humanSessionTitle(
      s.title,
      s.branch?.trim() || untitledSessionTitle(s.lastActivityAt, timeZone),
    ),
    state: ended ? "Ended" : (idle ?? sessionStatusWords(s)),
    tone: live || s.state === "failed" ? TONE[sessionStatusOf(s)] : "quiet",
    where: [aiTool, s.model && modelLabel(s.model), machineNameFor(input.machineNames, s.machine)]
      .filter(Boolean)
      .join(" · "),
    when: idle ? "" : whenWords(s.lastActivityAt, input.now, live, timeZone),
    why: live ? null : s.stopped ? stoppedLaneShort(s.stopped) : endShort(s.ended),
    live,
    href: s.openUrl ?? null,
    times: 1,
  };
}

export function projectSessionRows(input: {
  sessions: ReadonlyArray<SessionInput>;
  /** The names this project goes by as a tab (its name, its folder's name). */
  projectKeys: readonly string[];
  /** AI tool names by id; an id with no name is shown as recorded. */
  aiToolNames: Readonly<Record<string, string>>;
  machineNames: MachineNames;
  /** The clock ages are measured against; now, unless a test says otherwise. */
  now?: number;
  /** The reader's time zone. */
  timeZone?: string;
}): ProjectSessionRow[] {
  const now = input.now ?? Date.now();
  const keys = new Set(input.projectKeys.map((k) => k.toLowerCase()));
  const mine = input.sessions.filter(
    (s) =>
      keys.has(s.projectKey.toLowerCase()) ||
      (s.tab && keys.has(baseProjectKey(s.tab).toLowerCase())),
  );
  const rank = (s: SessionInput) =>
    s.liveness === "live_pty" ? (s.state === "waiting" ? 0 : s.state === "working" ? 1 : 2) : 3;
  return [...mine]
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Date.parse(b.lastActivityAt ?? "") - Date.parse(a.lastActivityAt ?? "") ||
        a.id.localeCompare(b.id),
    )
    .map((s) => toRow(s, { ...input, now }));
}

/**
 * The same task that ended the same way again is one row with a count, the
 * newest first: nine tries of one check are one fact, not nine lines.
 */
export function foldRepeats(rows: readonly ProjectSessionRow[]): ProjectSessionRow[] {
  const out: ProjectSessionRow[] = [];
  const at = new Map<string, number>();
  for (const row of rows) {
    const key = JSON.stringify([row.name, row.state, row.why]);
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.length);
      out.push(row);
    } else out[i] = { ...out[i]!, times: out[i]!.times + row.times };
  }
  return out;
}

/** "1 working", "2 asking you", or null: the count beside the tab's name. */
export function projectSessionsBadge(rows: readonly ProjectSessionRow[]): string | null {
  const asking = rows.filter((r) => r.tone === "attention").length;
  if (asking > 0) return `${asking} asking you`;
  const working = rows.filter((r) => r.tone === "working").length;
  return working > 0 ? `${working} working` : null;
}
