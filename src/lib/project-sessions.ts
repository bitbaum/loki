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

/** The AI tools by the id a session records, as a person names them. */
export const AI_TOOL_NAMES: Readonly<Record<string, string>> = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Antigravity",
  grok: "Grok",
  cursor: "Cursor",
  agent: "Cursor",
  opencode: "OpenCode",
  hermes: "Hermes",
};

export type ProjectSessionRow = {
  id: string;
  /** The project it works in, as the index records it. */
  project: string;
  /** What the session was for. Its task's name; never the prompt's first words. */
  name: string;
  /** "Working", "Asking you", "Open", "Finished", "Failed", "Queued", "Ended". */
  state: string;
  tone: "working" | "attention" | "quiet" | "bad";
  /** "Claude Code · fable · g-latitudee7470". */
  where: string;
  /** "now", "12 min ago", "Wed 21:45". */
  when: string;
  /** Why Loki stopped it itself, when it did. */
  stopped: string | null;
  live: boolean;
  /** Where it opens in the Terminal; null when it cannot be opened. */
  href: string | null;
};

const STATE_WORD: Record<SessionRecord["state"], string> = {
  working: "Working",
  waiting: "Asking you",
  idle: "Open",
  done: "Finished",
  failed: "Failed",
  queued: "Queued",
};

function whenWords(iso: string | null, now: number, live: boolean): string {
  if (!iso) return "time not recorded";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "time not recorded";
  const ms = Math.max(0, now - t);
  if (live && ms < 90_000) return "now";
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))} min ago`;
  if (ms < 24 * 3_600_000) return `${Math.round(ms / 3_600_000)} h ago`;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Zurich",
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
> & { openUrl?: string | null; activity?: SessionActivity | null };

function toRow(
  s: SessionInput,
  input: { aiToolNames: Readonly<Record<string, string>>; machineNames: MachineNames; now: number },
): ProjectSessionRow {
  const live = s.liveness === "live_pty";
  const ended = !live && s.state !== "done" && s.state !== "failed" && s.state !== "queued";
  const aiTool = s.provider
    ? (input.aiToolNames[s.provider] ?? s.provider)
    : "AI tool not recorded";
  return {
    id: s.id,
    project: s.projectKey,
    name: s.title?.trim() || "Session with no name recorded",
    state: ended ? "Ended" : STATE_WORD[s.state],
    tone:
      s.state === "failed"
        ? "bad"
        : s.state === "waiting" && live
          ? "attention"
          : s.state === "working" && live
            ? "working"
            : "quiet",
    where: [aiTool, s.model && modelLabel(s.model), machineNameFor(input.machineNames, s.machine)]
      .filter(Boolean)
      .join(" · "),
    when: whenWords(s.lastActivityAt, input.now, live),
    stopped: s.stopped ? stoppedLaneShort(s.stopped) : null,
    live,
    href: s.openUrl ?? null,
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
 * What is running now, in every project: the open sessions that ask you
 * something, then the ones that have gone quiet in the middle of their work,
 * then the ones at work. An open session with nothing to do is not running.
 */
export function sessionsNow(input: {
  sessions: ReadonlyArray<SessionInput>;
  machineNames: MachineNames;
  now?: number;
}): ProjectSessionRow[] {
  const now = input.now ?? Date.now();
  const rank = (s: SessionInput) => (s.state === "waiting" ? 0 : s.activity?.stalled ? 1 : 2);
  return input.sessions
    .filter((s) => s.liveness === "live_pty" && (s.state === "waiting" || s.state === "working"))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Date.parse(b.lastActivityAt ?? "") - Date.parse(a.lastActivityAt ?? "") ||
        a.id.localeCompare(b.id),
    )
    .map((s) => {
      const row = toRow(s, { aiToolNames: AI_TOOL_NAMES, machineNames: input.machineNames, now });
      return rank(s) === 1 ? { ...row, state: "Stalled", tone: "attention" as const } : row;
    });
}

/** "1 working", "2 asking you", or null: the count beside the tab's name. */
export function projectSessionsBadge(rows: readonly ProjectSessionRow[]): string | null {
  const asking = rows.filter((r) => r.tone === "attention").length;
  if (asking > 0) return `${asking} asking you`;
  const working = rows.filter((r) => r.tone === "working").length;
  return working > 0 ? `${working} working` : null;
}
