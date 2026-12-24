/**
 * Why a session ended, in the words a person reads, and the record the
 * runner writes down so the terminal can keep the session under Earlier.
 *
 * On 21 Dec 2026 a working Codex session was stopped by the memory watchdog
 * at 14:35. By 14:52 the terminal showed "Nothing open", the ended session
 * was not listed with a reason, and no alert was raised. A later runner
 * restart dropped another running session, and after the reconnect the
 * footer fell back to a model nobody picked.
 *
 * Pure: no clock of its own, no disk. The runner records; the session index
 * and the terminal read.
 */
import { isTranscriptProvider, transcriptLocation } from "@/lib/transcript-providers";

export const SESSION_END_WHYS = [
  "over-memory",
  "not-answering",
  "builder-at-limit",
  "reaper",
  "idle",
  "crash",
  "quota",
  "exit",
  "runner-restart",
  "app-closed",
  "closed",
] as const;

export type SessionEndWhy = (typeof SESSION_END_WHYS)[number];

/** The stops the memory and freeze watchdog makes (agent-execution/box-watch). */
const WATCHDOG_WHYS = ["over-memory", "not-answering", "builder-at-limit"] as const;
export type WatchdogEndWhy = (typeof WATCHDOG_WHYS)[number];

export function isWatchdogEnd(why: SessionEndWhy): why is WatchdogEndWhy {
  return (WATCHDOG_WHYS as readonly SessionEndWhy[]).includes(why);
}

export type SessionEnd = {
  tab: string;
  why: SessionEndWhy;
  /** ISO time the session ended. */
  at: string;
  /** Bytes the session held, when the stop measured them. */
  heldBytes?: number;
  /** The cap that applied at the stop, from the live configuration. */
  capBytes?: number;
  /** How the process ended by itself: its exit code, or the signal's number. */
  exitCode?: number;
  signal?: number;
  /** The kernel ended it at the memory limit; not a stop by Loki. */
  outOfMemory?: boolean;
  model?: string;
  effort?: string;
  folder?: string;
  task?: string;
  projectKey?: string;
  provider?: string;
  /** True when the session was at work and did not finish. */
  unexpected: boolean;
  /** Where uncommitted files were copied before the stop, when the snapshot succeeded. */
  snapshotDir?: string;
  /** True when the snapshot ran and found the files kept. */
  filesKept?: boolean;
  /** Why a snapshot could not be made. */
  snapshotFailed?: string;
  /** ISO time Loki brought the session back by itself (lib/session-heal). */
  resumedAt?: string;
  /** The AI tool that went on with it, when it was not the same one (R89). */
  handedTo?: string;
  /** Why Loki did not bring it back. */
  notResumed?: string;
};

/** How long an end is still listed (two weeks, matching a resumable lane). */
export const SESSION_END_LISTED_MS = 14 * 24 * 60 * 60_000;
const SESSION_ENDS_MAX = 40;

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/** Product clock when the viewer's zone is not known: Cato reads Zurich. */
export const SESSION_DISPLAY_TZ = "Europe/Zurich";

/** The viewer's zone in the browser; Zurich on the server. */
export function sessionDisplayTimeZone(explicit?: string | null): string {
  if (explicit?.trim()) return explicit.trim();
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) return tz;
  } catch {
    /* the product clock still works */
  }
  return SESSION_DISPLAY_TZ;
}

type ClockParts = { year: number; month: number; day: number; hour: string; minute: string };

function clockParts(iso: string, timeZone = SESSION_DISPLAY_TZ): ClockParts | null {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const bag = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour: bag.hour ?? "00",
    minute: bag.minute ?? "00",
  };
}

function dayKey(p: ClockParts): number {
  return Date.UTC(p.year, p.month - 1, p.day);
}

/**
 * "today 15:35", "yesterday 15:35", or "21 Dec 15:35". Bare HH:MM made
 * yesterday's rows look out of order.
 */
export function earlierWhen(
  iso: string | null | undefined,
  now = Date.now(),
  timeZone = SESSION_DISPLAY_TZ,
): string | null {
  if (!iso) return null;
  const at = clockParts(iso, timeZone);
  const today = clockParts(new Date(now).toISOString(), timeZone);
  if (!at || !today) return null;
  const hhmm = `${at.hour}:${at.minute}`;
  const delta = Math.round((dayKey(today) - dayKey(at)) / 86_400_000);
  if (delta === 0) return `today ${hhmm}`;
  if (delta === 1) return `yesterday ${hhmm}`;
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
  }).format(new Date(iso));
  return `${date} ${hhmm}`;
}

/** "19 Dec" in the viewer's zone, for an untitled session. */
export function earlierDayLabel(
  iso: string | null | undefined,
  timeZone = SESSION_DISPLAY_TZ,
): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
  }).format(d);
}

export function isSessionEndWhy(value: unknown): value is SessionEndWhy {
  return typeof value === "string" && (SESSION_END_WHYS as readonly string[]).includes(value);
}

/** How long after a stop the session's own exit still belongs to that stop. */
export const WATCHDOG_STOP_SETTLES_MS = 2 * 60_000;

/**
 * The record to keep when a session's end is written down twice. Stopping a
 * session also closes it and makes its process exit, and each of those writes
 * an end too. On 22 Dec 2026 the later "closed" replaced the memory stop and
 * the Terminal said "The session was closed". The stop's reason, time and
 * sizes stay; what the later record learned (the copied files) is added.
 * `previous` is the stop this session was given and has not been started
 * again since, or null.
 */
export function settleSessionEnd(previous: SessionEnd | null, next: SessionEnd): SessionEnd {
  if (!previous || !isWatchdogEnd(previous.why)) return next;
  if (previous.tab.toLowerCase() !== next.tab.toLowerCase()) return next;
  const after = Date.parse(next.at) - Date.parse(previous.at);
  if (!(after >= 0 && after <= WATCHDOG_STOP_SETTLES_MS)) return next;
  return {
    ...next,
    ...previous,
    ...(next.snapshotDir ? { snapshotDir: next.snapshotDir } : {}),
    ...(next.filesKept !== undefined ? { filesKept: next.filesKept } : {}),
    ...(next.snapshotFailed ? { snapshotFailed: next.snapshotFailed } : {}),
  };
}

/**
 * What an AI tool's own exit means. Leaving it (`/exit`, or Ctrl-C twice) ends
 * the session on purpose: it was called a crash, and Loki brought back what a
 * person had just left.
 */
export function endOfOwnExit(
  exit: { exitCode?: number | null; signal?: number | null },
  outOfUsage: boolean,
): "quota" | "exit" | "crash" {
  if (outOfUsage) return "quota";
  const interrupted = exit.signal === 2 || (!exit.signal && exit.exitCode === 130);
  return interrupted || (!exit.signal && exit.exitCode === 0) ? "exit" : "crash";
}

/** A session that was working and did not finish: the builder is told. */
export function sessionEndUnexpected(why: SessionEndWhy, wasWorking: boolean): boolean {
  if (!wasWorking) return false;
  return why !== "closed" && why !== "exit" && why !== "idle" && why !== "app-closed";
}

/**
 * The sentence under Earlier. Memory stops name the real measured hold and
 * the real cap that applied, never a hardcoded size.
 */
export function sessionEndReason(
  end: Pick<
    SessionEnd,
    | "why"
    | "at"
    | "heldBytes"
    | "capBytes"
    | "exitCode"
    | "signal"
    | "outOfMemory"
    | "filesKept"
    | "snapshotDir"
    | "snapshotFailed"
  > &
    Pick<SessionEnd, "resumedAt" | "notResumed" | "handedTo">,
  now?: number,
  timeZone = SESSION_DISPLAY_TZ,
): string {
  const at = earlierWhen(end.at, now, timeZone);
  const when = at ? ` ${at}` : "";
  const line = (() => {
    const has = (n: number | undefined): n is number => typeof n === "number" && n > 0;
    switch (end.why) {
      case "over-memory": {
        if (has(end.heldBytes) && has(end.capBytes)) {
          return `Stopped by Loki: memory ${gb(end.heldBytes)} of ${gb(end.capBytes)}${at ? `, ${at}` : ""}.`;
        }
        return `Stopped by Loki${when}: the session used more memory than one session may have.`;
      }
      case "not-answering":
        return `Stopped by Loki${when}: the session had stopped answering.`;
      case "builder-at-limit":
        return `Stopped by Loki${when}: the machine ran out of memory and this session held the most${
          has(end.heldBytes) ? ` (${gb(end.heldBytes)})` : ""
        }.`;
      case "reaper":
        return `Stopped by Loki${when}: the session's container was gone.`;
      case "idle":
        return `Closed by Loki${when}: nobody had used the session for hours.`;
      case "crash": {
        const how = exitWords(end);
        const held =
          has(end.heldBytes) && has(end.capBytes)
            ? `, holding ${gb(end.heldBytes)} of ${gb(end.capBytes)}`
            : "";
        if (end.outOfMemory) return `Stopped: out of memory${when}${held}.`;
        return `The session stopped unexpectedly${when}${held}${how ? ` (${how})` : ""}.`;
      }
      case "quota":
        return `The session stopped${when}: the AI tool ran out of usage.`;
      case "exit":
        return `The session ended${when}.`;
      case "runner-restart":
        return `The builder restarted${when} and this session ended with it.`;
      case "app-closed":
        return `Loki Desktop was closed${when} and this session ended with it.`;
      case "closed":
        return `The session was closed${when}.`;
    }
  })();
  const resumed = earlierWhen(end.resumedAt, now, timeZone);
  const after = resumed
    ? end.handedTo
      ? ` ${end.handedTo} went on with it ${resumed}.`
      : ` Loki resumed it ${resumed}.`
    : end.notResumed
      ? ` Not resumed by itself: ${end.notResumed}`
      : "";
  return `${withKept(line, end)}${after}`;
}

/** Signals a person may meet, by number; a container adds 128 to the code. */
const SIGNALS: Record<number, string> = {
  1: "its terminal closed",
  2: "interrupted",
  6: "it aborted",
  9: "killed",
  11: "a memory fault",
  15: "told to stop",
};

/** "exit code 137: killed", or null when the process did not say. */
export function exitWords(end: Pick<SessionEnd, "exitCode" | "signal">): string | null {
  if (end.signal)
    return `signal ${end.signal}${SIGNALS[end.signal] ? `: ${SIGNALS[end.signal]}` : ""}`;
  if (end.exitCode === undefined) return null;
  const by = end.exitCode > 128 ? SIGNALS[end.exitCode - 128] : undefined;
  return `exit code ${end.exitCode}${by ? `: ${by}` : ""}`;
}

function withKept(
  line: string,
  end: Pick<SessionEnd, "filesKept" | "snapshotDir" | "snapshotFailed">,
): string {
  if (end.filesKept === true && end.snapshotDir) {
    return `${line} Uncommitted files were copied to ${end.snapshotDir}.`;
  }
  if (end.filesKept === false) {
    return `${line} The uncommitted files could not be snapshotted${
      end.snapshotFailed ? ` (${end.snapshotFailed})` : ""
    }.`;
  }
  return line;
}

/**
 * Every ended session resumes: the same AI tool, conversation and folder. A
 * crash used to offer "Relaunch", which started over elsewhere (R134-14).
 */
export function sessionEndAction(_why: SessionEndWhy): "Resume" {
  return "Resume";
}

/**
 * What a resumed session does about files that were not safe (R67): take them
 * from the copy, or write them again from its own log, which has the text of
 * every file it wrote. A way back, not a substitute for the copy.
 */
function recoverWords(
  end: Pick<SessionEnd, "folder" | "provider" | "filesKept" | "snapshotDir">,
): string {
  if (end.filesKept === false) {
    const log =
      isTranscriptProvider(end.provider) && end.folder
        ? ` (~/${transcriptLocation(end.provider, { cwd: end.folder })})`
        : "";
    return ` Its uncommitted files could not be copied before the stop. Compare the folder with your own log${log}: write again what is missing from the text there, commit it, and say which files you could not bring back.`;
  }
  return end.snapshotDir
    ? ` A copy of its uncommitted files is in ${end.snapshotDir}: if any is missing from the folder, take it from there.`
    : "";
}

/** How every message Loki itself writes to a session it reopens ends. */
const RESUME_ASK =
  "Continue the same work from the files in this folder. First say in two lines where things stand.";
const RESUME_OPENS =
  /^(?:Stopped by Loki|Stopped: out of memory|Closed by Loki|Loki stopped (?:the previous|this) session|The (?:previous )?session (?:stopped|ended|was closed)|The builder restarted|Loki Desktop was closed)/;
const RESUME_SAYS =
  /^(?:Stopped|Closed) by Loki\b|The worktree is still at |The task was: |Continue the same work|Loki resumed this session|Loki handed the work to you/;

/**
 * What the session is for, out of words that may be Loki's own. Resuming
 * sends the AI tool a message written by Loki; taken for the person's
 * request, it became the session's name ("Stopped by Loki: memory 4.9 GB
 * of"). Such a message gives the task it quotes, or null when it quotes none;
 * a person's own words come back as they are.
 */
export function taskNotResumeWords(text: string | null | undefined): string | null {
  let words = text?.trim() ?? "";
  // A task can itself be a resume message, from before this was sorted out.
  for (let depth = 0; depth < 4; depth++) {
    if (!words) return null;
    if (!RESUME_OPENS.test(words) || !RESUME_SAYS.test(words)) return words;
    words =
      /The task was: ([\s\S]*?)(?= Its uncommitted files could| A copy of its uncommitted files| Continue the same work| The worktree is still at|\n|$)/
        .exec(words)?.[1]
        ?.trim() ?? "";
  }
  return null;
}

export function resumeAfterEndPrompt(
  end: Pick<
    SessionEnd,
    "why" | "folder" | "task" | "provider" | "filesKept" | "snapshotDir" | "outOfMemory"
  >,
): string {
  const where = end.folder ? ` The worktree is still at ${end.folder}.` : "";
  const asked = taskNotResumeWords(end.task);
  const task = asked ? ` The task was: ${asked}` : "";
  const cause = sessionEndReason({ why: end.why, at: "", outOfMemory: end.outOfMemory });
  return `${cause}${where}${task}${recoverWords(end)} ${RESUME_ASK}`;
}

export function recentEnds(ends: readonly SessionEnd[], now: number): SessionEnd[] {
  const seen = new Set<string>();
  const out: SessionEnd[] = [];
  for (const e of [...ends].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const at = Date.parse(e.at);
    if (!Number.isFinite(at) || now - at > SESSION_END_LISTED_MS) continue;
    const key = e.tab.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= SESSION_ENDS_MAX) break;
  }
  return out;
}

export function sanitizeSessionEnds(raw: unknown): SessionEnd[] {
  if (!Array.isArray(raw)) return [];
  const out: SessionEnd[] = [];
  for (const r of raw.slice(0, SESSION_ENDS_MAX)) {
    const s = r as Record<string, unknown> | null;
    if (
      !s ||
      typeof s.tab !== "string" ||
      s.tab.length === 0 ||
      s.tab.length > 200 ||
      typeof s.at !== "string" ||
      !Number.isFinite(Date.parse(s.at)) ||
      !isSessionEndWhy(s.why)
    ) {
      continue;
    }
    const num = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
    const text = (v: unknown, max: number) =>
      typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
    out.push({
      tab: s.tab,
      why: s.why,
      at: new Date(s.at).toISOString(),
      unexpected: s.unexpected === true,
      ...(num(s.heldBytes) !== undefined ? { heldBytes: num(s.heldBytes) } : {}),
      ...(num(s.capBytes) !== undefined ? { capBytes: num(s.capBytes) } : {}),
      ...(num(s.exitCode) !== undefined ? { exitCode: num(s.exitCode) } : {}),
      ...(num(s.signal) !== undefined ? { signal: num(s.signal) } : {}),
      ...(s.outOfMemory === true ? { outOfMemory: true } : {}),
      ...(text(s.model, 80) ? { model: text(s.model, 80) } : {}),
      ...(text(s.effort, 40) ? { effort: text(s.effort, 40) } : {}),
      ...(text(s.folder, 400) ? { folder: text(s.folder, 400) } : {}),
      ...(text(s.task, 400) ? { task: text(s.task, 400) } : {}),
      ...(text(s.projectKey, 120) ? { projectKey: text(s.projectKey, 120) } : {}),
      ...(text(s.provider, 40) ? { provider: text(s.provider, 40) } : {}),
      ...(text(s.snapshotDir, 400) ? { snapshotDir: text(s.snapshotDir, 400) } : {}),
      ...(s.filesKept === true || s.filesKept === false ? { filesKept: s.filesKept } : {}),
      ...(text(s.snapshotFailed, 200) ? { snapshotFailed: text(s.snapshotFailed, 200) } : {}),
      ...(typeof s.resumedAt === "string" && Number.isFinite(Date.parse(s.resumedAt))
        ? { resumedAt: new Date(s.resumedAt).toISOString() }
        : {}),
      ...(text(s.handedTo, 40) ? { handedTo: text(s.handedTo, 40) } : {}),
      ...(text(s.notResumed, 200) ? { notResumed: text(s.notResumed, 200) } : {}),
    });
  }
  return out;
}

/** Ends that still need the builder: unexpected, and not yet resumed. */
export function unexpectedEnds(
  ends: readonly SessionEnd[],
  liveTabs: readonly string[],
  now: number,
): SessionEnd[] {
  const live = new Set(liveTabs.map((t) => t.toLowerCase()));
  return recentEnds(ends, now).filter((e) => e.unexpected && !live.has(e.tab.toLowerCase()));
}

/** Every end that is not live again: each one is a bell and Inbox item, but
 *  for the sessions that closed with Loki Desktop, which is one act of the
 *  person's own and not five pieces of news. */
export function endsToAnnounce(
  ends: readonly SessionEnd[],
  liveTabs: readonly string[],
  now: number,
): SessionEnd[] {
  const live = new Set(liveTabs.map((t) => t.toLowerCase()));
  // A session Loki already brought back is live again, and still worth saying.
  return recentEnds(ends, now).filter(
    (e) => e.resumedAt || (e.why !== "app-closed" && !live.has(e.tab.toLowerCase())),
  );
}

/** Of these ends, the ones an earlier alert was already about: the same
 *  session, stopped at the same moment. */
export function endsToldAlready(
  ends: readonly SessionEnd[],
  told: ReadonlyArray<{ tab?: unknown; at?: unknown } | null>,
): Set<SessionEnd> {
  const key = (tab: unknown, at: unknown) =>
    typeof tab === "string" && typeof at === "string" ? `${tab.toLowerCase()} ${at}` : "";
  const before = new Set(told.map((m) => key(m?.tab, m?.at)));
  return new Set(ends.filter((e) => before.has(key(e.tab, e.at))));
}
