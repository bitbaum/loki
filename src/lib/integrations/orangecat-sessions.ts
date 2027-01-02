/**
 * What OrangeCat may read about one person's agent sessions
 * (/api/orangecat/sessions): the contract, and the pure shaping behind it.
 *
 * A bot on OrangeCat steers the person's Claude Code sessions through the
 * signed rail. To do that it has to read what a person reads on Control and
 * Watch: which sessions exist, what each is doing, where its last run is on
 * the road to live, and what the agent actually said. Until this file the
 * conversation was only readable over a cookie-only SSE
 * (/api/control/transcript-stream), so a bot could send a prompt and never
 * see the answer.
 *
 * Nothing here derives a status. The state is the canonical one
 * (lib/feedback/canonical-status) that the run-track loader already returns;
 * the road is the track's own summary sentence. This file only decides what
 * crosses to OrangeCat, and clips it.
 */
import { APP_URL } from "@/config/brand";
import type { TranscriptItem } from "@/lib/claude-transcript";
import { sessionOpenUrl } from "@/lib/dispatch-card";
import type { RunHandoff } from "@/lib/run-handoff";

/** Transcript items in one answer. */
export const SESSIONS_MAX_ITEMS = 40;
export const SESSIONS_DEFAULT_ITEMS = 12;
/** One item's text. A whole file read must not cross the rail. */
export const SESSIONS_ITEM_CHARS = 1200;
const TASK_CHARS = 200;

/** A session with no run on record is idle; every other state is canonical. */
export type SessionState =
  "idle" | "queued" | "starting" | "working" | "needs_you" | "done" | "failed";

export interface SessionRow {
  project: string;
  /** The builder the session runs on ("cloud" | "local"): the one its run is
   *  on, else the one the project prefers; null only when neither is known. */
  builder: string | null;
  /** The agent's PTY is up now, by the runner's own list of what it runs.
   *  False when it is not there or the runner has not reported lately: it is
   *  never a claim made from "a builder is connected" (4 Dec 2026: every row,
   *  finished lanes included, said true). */
  online: boolean;
  state: SessionState;
  label: string;
  /** Why, in a sentence, on Needs you and Failed; null otherwise. */
  reason: string | null;
  /** What was asked, in one line. */
  task: string | null;
  /** ISO time of the newest transcript frame, else the runner's last progress. */
  lastActivityAt: string | null;
  runId: string | null;
  /** The road to live in one sentence (lib/run-track). */
  track: string | null;
  prUrl: string | null;
  /** Where a person watches this run. */
  statusUrl: string | null;
  /** The session's name on its builder: the project, or a parallel lane of it. */
  session: string;
  /** The same session in Loki's Terminal, on any device the person is signed in on. */
  openUrl: string;
  /**
   * What the agent reported when it finished (lib/run-handoff): what it did,
   * what it checked, what should come next. The answer to a one-off question
   * lives here, and stays after its session is closed. Null until it reports.
   */
  handoff: RunHandoff | null;
}

export interface SessionRowInput {
  project: string;
  builderPref: string | null;
  presence: { cloud: boolean; local: boolean; any: boolean };
  /**
   * Is the session's agent up now (lib/run-status tabAlive): true, false, or
   * null when the runner cannot tell. Absent only for a caller that has not
   * read the runner; then `online` falls back to builder presence.
   */
  agentAlive?: boolean | null;
  /**
   * What the open session itself is doing, when its run no longer says it: the
   * run closed and the session went on, or the run was an earlier session's.
   */
  now?: { state: SessionState; label: string; reason: string | null } | null;
  /** Null when this session has no run. */
  run: {
    id: string;
    state: string;
    label: string;
    reason: string | null;
    task: string | null;
    track: string | null;
    prUrl: string | null;
    lastProgressAt: string | null;
    handoff?: RunHandoff | null;
  } | null;
  /** Epoch ms of the newest cached transcript frame for the session. */
  transcriptAt: number | null;
  /** The session's tab when it is not the project's own (a parallel lane). */
  tab?: string | null;
  /** The builder the session runs on, for its link; else the stored preference. */
  channel?: "cloud" | "local" | null;
}

const STATES: ReadonlySet<string> = new Set([
  "queued",
  "starting",
  "working",
  "needs_you",
  "done",
  "failed",
]);

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** One line: the first non-empty line of what was asked. */
export function oneLine(text: string | null | undefined): string | null {
  const line = (text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  return line ? clip(line, TASK_CHARS) : null;
}

/** Only an http(s) URL crosses the boundary. */
function safeUrl(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

/** Where a person follows one run: the same address the API serves it at. */
export function runStatusUrl(runId: string): string {
  return `${APP_URL}/api/orchestration/runs/${runId}`;
}

export function shapeSessionRow(input: SessionRowInput): SessionRow {
  const { run, presence } = input;
  const builder =
    input.builderPref === "cloud" || input.builderPref === "local" ? input.builderPref : null;
  const online =
    input.agentAlive !== undefined
      ? input.agentAlive === true
      : builder
        ? presence[builder]
        : presence.any;
  const now = input.now ?? null;
  const state: SessionState =
    now?.state ?? (run && STATES.has(run.state) ? (run.state as SessionState) : "idle");
  const lastActivityAt =
    input.transcriptAt != null
      ? new Date(input.transcriptAt).toISOString()
      : (run?.lastProgressAt ?? null);
  return {
    project: input.project,
    builder: input.channel ?? builder,
    online,
    state,
    label: now?.label ?? (run && state !== "idle" ? run.label : "Idle"),
    reason: now ? now.reason : (run?.reason ?? null),
    task: oneLine(run?.task),
    lastActivityAt,
    runId: run?.id ?? null,
    // The road of a closed run is not what the session is on now.
    track: now ? null : (run?.track ?? null),
    prUrl: safeUrl(run?.prUrl),
    statusUrl: run ? runStatusUrl(run.id) : null,
    session: input.tab || input.project,
    openUrl: sessionOpenUrl(input.tab || input.project, input.channel ?? builder, run?.id ?? null),
    handoff: run?.handoff ?? null,
  };
}

/** Sessions that need the person lead, then working ones, then the rest in list order. */
export function orderSessions(rows: SessionRow[]): SessionRow[] {
  const rank = (r: SessionRow) =>
    r.state === "needs_you" || r.state === "failed"
      ? 0
      : r.state === "working" || r.state === "starting" || r.state === "queued"
        ? 1
        : 2;
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => rank(a.row) - rank(b.row) || a.i - b.i)
    .map((x) => x.row);
}

export interface SessionTranscriptItem {
  kind: "user" | "assistant" | "tool" | "note";
  at: string | null;
  text: string;
}

/**
 * The last `count` items of a conversation, as text a model can quote.
 * A tool row reads "name: what it touched", then its result preview.
 */
export function shapeTranscriptItems(
  items: readonly TranscriptItem[],
  count: number = SESSIONS_DEFAULT_ITEMS,
): SessionTranscriptItem[] {
  const n = Math.max(1, Math.min(SESSIONS_MAX_ITEMS, Math.floor(count) || SESSIONS_DEFAULT_ITEMS));
  return items.slice(-n).flatMap((item): SessionTranscriptItem[] => {
    if (item.kind === "user" || item.kind === "assistant") {
      const text = clip(item.text ?? "", SESSIONS_ITEM_CHARS);
      return text ? [{ kind: item.kind, at: item.at, text }] : [];
    }
    if (item.kind === "tool") {
      const head = `${item.name}: ${item.summary}`.trim();
      const tail = item.result ? `\n${item.result}` : "";
      const mark =
        item.status === "error" ? " (failed)" : item.status === "running" ? " (running)" : "";
      return [
        { kind: "tool", at: item.at, text: clip(`${head}${mark}${tail}`, SESSIONS_ITEM_CHARS) },
      ];
    }
    const text = clip((item as { text?: string }).text ?? "", SESSIONS_ITEM_CHARS);
    return text ? [{ kind: "note", at: item.at, text }] : [];
  });
}

/** The conversation as it crosses the rail, with how fresh the copy is. */
export interface SessionTranscript {
  project: string;
  /** ISO time the server last received a frame of it. */
  at: string;
  /**
   * True when someone (a person on Terminal, or a bot's watch) was viewing
   * the session, or the runner sent a fresh snapshot for this read. False
   * when only an older copy was there: it may be missing the latest turns.
   */
  live: boolean;
  items: SessionTranscriptItem[];
}

export function shapeTranscript(
  project: string,
  frame: { at: number; items: readonly TranscriptItem[] },
  live: boolean,
  count: number = SESSIONS_DEFAULT_ITEMS,
): SessionTranscript {
  return {
    project,
    at: new Date(frame.at).toISOString(),
    live,
    items: shapeTranscriptItems(frame.items, count),
  };
}
