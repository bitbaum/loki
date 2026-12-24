/**
 * How a session is named and how an ended one is described in a list.
 *
 * Earlier used to show the raw brief ("Causius round 5. Read /home/ubuntu/.loki/briefs/…")
 * cut by an ellipsis, and a legacy row with no end record said only "Ended".
 * A person needs a short human title, never a file path, and the real reason
 * or an honest "reason not recorded".
 *
 * Live rows on 22 Dec 2026 still showed prompts cut at a fixed length
 * ("Continue draft PR substrata#431 (branch"). The short line is now a
 * 3-to-6-word summary of the task, never a mid-word cut.
 */
import { stoppedLaneShort, type StoppedWhy } from "@/lib/agent-execution/box-watch";
import {
  earlierDayLabel,
  earlierWhen,
  SESSION_DISPLAY_TZ,
  sessionEndAction,
  sessionEndReason,
  taskNotResumeWords,
  type SessionEnd,
} from "@/lib/session-end";
import { projectTitle } from "@/lib/project-display";

import { baseProjectKey } from "@/lib/run-tab";

export { earlierDayLabel, earlierWhen, SESSION_DISPLAY_TZ } from "@/lib/session-end";

/** "Ended, reason not recorded" — never a guessed cause. */
export const SESSION_END_REASON_UNKNOWN = "Ended, reason not recorded";

/** Shown on every Earlier row when no folder was stored or derived. */
export const SESSION_FOLDER_UNKNOWN = "folder unknown";

const PATH =
  /(?:^|[\s"'`(])(?:~\/|\/(?:home|Users|opt|var|tmp|usr|private)\/|[A-Za-z]:\\)[^\s"'`)]+/g;

const STOP_END = new Set([
  "a",
  "an",
  "the",
  "to",
  "of",
  "for",
  "and",
  "or",
  "on",
  "in",
  "with",
  "from",
  "this",
  "that",
  "not",
  "at",
  "by",
  "than",
  "where",
  "any",
  "which",
  "who",
  "whom",
  "whose",
  "what",
  "when",
  "how",
  "if",
  "then",
  "into",
  "onto",
  "about",
  "over",
  "under",
  "after",
  "before",
  "between",
  "through",
  "during",
  "without",
  "within",
]);

const ID_TOKEN = /^(?:fc\/)?[0-9a-f]{7,}$/i;
const HASHY = /\b(?:fc\/)?[0-9a-f]{7,}(?:-[0-9a-f]{4,})*\b/gi;
const BRANCH_CLAUSE = /\(\s*branch\b[^)]*\)?/gi;

/** True when the whole string is a filesystem path, not a title. */
function looksLikeFilePath(value: string): boolean {
  const t = value.trim();
  return /^(?:~\/|\/|[A-Za-z]:\\)/.test(t) || /\/(?:home|Users)\//.test(t);
}

export function looksTruncated(raw: string): boolean {
  const t = raw.trim();
  return /(?:…|\.\.\.)$/.test(t) || /\([^)]*$/.test(t) || /["“][^"”]*$/.test(t);
}

/** Drop a stored ellipsis and a last token the cut left unfinished. */
function dropUnfinishedTail(text: string, raw: string): string {
  let t = text.replace(/(?:…|\.\.\.)+$/g, "").trim();
  const opens = (t.match(/\(/g) ?? []).length;
  const closes = (t.match(/\)/g) ?? []).length;
  if (opens > closes) t = t.replace(/\s*\([^)]*$/, "").trim();
  const withoutParen = t.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (withoutParen.split(/\s+/).filter(Boolean).length >= 3) t = withoutParen;
  if (looksTruncated(raw) || looksTruncated(text)) {
    const words = t.split(/\s+/).filter(Boolean);
    const last = words.at(-1) ?? "";
    if (words.length > 1 && (/^[A-Za-z]$/.test(last) || /[-–—/]$/.test(last))) {
      words.pop();
      t = words.join(" ");
    }
  }
  return t;
}

function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function trimStopEnd(words: string[]): string[] {
  const next = [...words];
  while (next.length > 3) {
    const last = next
      .at(-1)!
      .toLowerCase()
      .replace(/[^a-z0-9#]+$/g, "");
    if (!STOP_END.has(last)) break;
    next.pop();
  }
  return next;
}

/** Drop branch ids, hashes and "(branch …)" so a title never wraps mid-id. */
export function stripTitleIds(text: string): string {
  return text
    .replace(BRANCH_CLAUSE, " ")
    .replace(HASHY, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.:;,-]+|[\s.:;,-]+$/g, "")
    .trim();
}

function endsComplete(words: string[]): boolean {
  const last =
    words
      .at(-1)
      ?.toLowerCase()
      .replace(/[^a-z0-9#]+$/g, "") ?? "";
  return Boolean(last) && !STOP_END.has(last) && !ID_TOKEN.test(last);
}

/** The task with paths and a stored ellipsis removed. Never a file path. */
export function fullSessionTitle(raw: string | null | undefined, fallback: string): string {
  const given = raw?.replace(/\s+/g, " ").trim() ?? "";
  if (!given) return fallback;
  const stripped = given
    .replace(/\bRead\s+(?:~\/|\/|[A-Za-z]:\\)[^\s]+/gi, " ")
    .replace(PATH, " ")
    .replace(/\s+/g, " ")
    .replace(/(?:…|\.\.\.)+$/g, "")
    .replace(/^[\s.:;,-]+|[\s.:;,-]+$/g, "")
    .trim();
  if (!stripped || looksLikeFilePath(stripped)) return fallback;
  return stripped;
}

/**
 * Prefer the longer recovered task when the stored title was cut short.
 * A stored ellipsis is enough to take the recovered words.
 */
export function preferFullerTitle(
  stored: string | null | undefined,
  recovered: string | null | undefined,
): string | null {
  const a = stored?.replace(/\s+/g, " ").trim() || null;
  const b = recovered?.replace(/\s+/g, " ").trim() || null;
  if (!b) return a;
  if (!a) return b;
  const aBare = a.replace(/(?:…|\.\.\.)+$/g, "").trim();
  if (looksTruncated(a) || b.length > aBare.length) return b;
  return a;
}

/**
 * A short human title of about 3 to 6 words, summarised rather than cut.
 * File paths and "Read /…" instructions are stripped. Never a mid-word cut
 * and never an ellipsis: the full task is in the title popover.
 */
export function humanSessionTitle(raw: string | null | undefined, fallback: string): string {
  const given = raw?.replace(/\s+/g, " ").trim() ?? "";
  const full = fullSessionTitle(raw, fallback);
  if (full === fallback && !given) return fallback;
  let short = full
    .replace(/^[A-Z],\s+\d{1,2}\s+[A-Z][a-z]{2}:\s+/, "")
    .replace(/^["']|["']$/g, "")
    .trim();
  short = dropUnfinishedTail(short, given);
  const clause = short.split(/\s*[:.!?]\s+/)[0]?.trim() ?? short;
  if (wordsOf(clause).length >= 3) short = clause;
  const comma = short.split(",")[0]?.trim() ?? short;
  if (wordsOf(comma).length >= 3 && wordsOf(comma).length <= 6) short = comma;
  short = stripTitleIds(short.replace(/["']/g, "").replace(/\s+/g, " ").trim());
  let words = wordsOf(short);
  if (words.length > 6) words = words.slice(0, 6);
  words = trimStopEnd(words);
  if (!endsComplete(words) && wordsOf(short).length > words.length) {
    const longer = trimStopEnd(wordsOf(short).slice(0, Math.min(8, wordsOf(short).length)));
    if (endsComplete(longer)) words = longer;
  }
  short = words.join(" ");
  if (!short || looksLikeFilePath(short) || short.toLowerCase() === fallback.toLowerCase()) {
    return fallback;
  }
  return short;
}

/** "Untitled session, 19 Dec" — never a bare project name. */
export function untitledSessionTitle(
  at: string | null | undefined,
  timeZone = SESSION_DISPLAY_TZ,
): string {
  const day = earlierDayLabel(at, timeZone);
  return day ? `Untitled session, ${day}` : "Untitled session";
}

export type SessionNameFacts = {
  folder?: string | null;
  branch?: string | null;
};

/** Project, then branch. A folder path is not a name a person reads. */
export function sessionPlaceName(project: string, facts?: SessionNameFacts): string {
  const branch = facts?.branch?.trim() || null;
  return [project, branch].filter(Boolean).join(" · ");
}

/** What the session is for, in a few words; null when nobody has said. */
export function sessionTask(project: string, rawTitle: string | null | undefined): string | null {
  const untitled = untitledSessionTitle(null);
  const human = humanSessionTitle(rawTitle, untitled);
  return !human || human === untitled || human.toLowerCase() === project.toLowerCase()
    ? null
    : human;
}

/** "Heidi · drills and verb forms", or just the project when nobody has said
 *  what the session is for: its name in a sentence, a notice or a push. */
export function sessionDisplayTitleOrProject(
  project: string,
  rawTitle: string | null | undefined,
): string {
  const task = sessionTask(project, taskNotResumeWords(rawTitle));
  return task ? `${project} · ${task}` : project;
}

/** The same from a session's tab, whose key ("loki~1a2b3c4d") no person reads. */
export function spokenSessionName(tab: string, rawTitle?: string | null): string {
  return sessionDisplayTitleOrProject(projectTitle({ name: tab }), rawTitle);
}

/** "Heidi · drills and verb forms" — project, then the short human title.
 *  With no task, its branch says which one it is; with neither, its day does:
 *  a bare project name on two rows tells nobody them apart (R125). */
export function sessionDisplayTitle(
  project: string,
  rawTitle: string | null | undefined,
  at?: string | null,
  timeZone = SESSION_DISPLAY_TZ,
  facts?: SessionNameFacts,
): string {
  const human = sessionTask(project, rawTitle);
  if (human) return `${project} · ${human}`;
  return facts?.branch?.trim()
    ? sessionPlaceName(project, facts)
    : `${project} · ${untitledSessionTitle(at, timeZone)}`;
}

export type EarlierSessionFacts = {
  /** It is being brought back and waits: that is what there is to say. */
  resuming?: { line: string } | null;
  ended?: SessionEnd | null;
  stopped?: (StoppedWhy & { at: string }) | null;
  /** Its machine has not answered since. */
  unreachableSince?: string | null;
  lastActivityAt?: string | null;
};

/** What there is to say of a session on a machine that does not answer. */
export function unreachableLine(
  since: string,
  now?: number,
  timeZone = SESSION_DISPLAY_TZ,
): string {
  const at = earlierWhen(since, now, timeZone);
  return `Its computer has not answered${at ? ` since ${at}` : ""}. The session may still be open there.`;
}

/**
 * The line under an Earlier title: when it ended and why.
 * A legacy row with no end record says the reason was not recorded and
 * shows its last-activity time.
 */
export function earlierSessionStatus(
  s: EarlierSessionFacts,
  now?: number,
  timeZone = SESSION_DISPLAY_TZ,
): {
  reason: string;
  action: "Resume";
} {
  if (s.resuming) return { reason: `Resuming. ${s.resuming.line}`, action: "Resume" };
  if (s.ended) {
    return {
      reason: sessionEndReason(s.ended, now, timeZone),
      action: sessionEndAction(s.ended.why),
    };
  }
  if (s.stopped) {
    const at = earlierWhen(s.stopped.at, now, timeZone);
    const why = stoppedLaneShort(s.stopped);
    return {
      reason: at ? `${why} ${at}` : why,
      action: "Resume",
    };
  }
  if (s.unreachableSince) {
    return { reason: unreachableLine(s.unreachableSince, now, timeZone), action: "Resume" };
  }
  const at = earlierWhen(s.lastActivityAt, now, timeZone);
  return {
    reason: at ? `${SESSION_END_REASON_UNKNOWN} · last activity ${at}` : SESSION_END_REASON_UNKNOWN,
    action: "Resume",
  };
}

/**
 * One folder form everywhere: the last two path segments, with …/ when the
 * path is longer. A bare project name is not a folder line.
 */
export function earlierDistinguisher(folder: string | null | undefined): string | null {
  if (!folder) return null;
  const parts = folder.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  if (parts.length > 2) return `…/${parts.slice(-2).join("/")}`;
  return `${folder.startsWith("/") ? "/" : ""}${parts.join("/")}`;
}

/** Every Earlier row gets a folder line, or the honest "folder unknown". */
export function earlierFolderLine(folder: string | null | undefined): string {
  const shown = earlierDistinguisher(folder);
  if (shown) return shown;
  if (folder?.trim()) return folder.trim();
  return SESSION_FOLDER_UNKNOWN;
}

/** Where an ended session worked: its folder, and its branch when known (R132). */
export function sessionPlaceLine(s: SessionNameFacts): string {
  return [earlierFolderLine(s.folder), s.branch?.trim()].filter(Boolean).join(" · ");
}

/** Newest ended session first, by the end time or the last activity. */
export function earlierNewestFirst<
  T extends { ended?: { at: string } | null; lastActivityAt?: string | null; id: string },
>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const tb = Date.parse(b.ended?.at ?? b.lastActivityAt ?? "") || 0;
    const ta = Date.parse(a.ended?.at ?? a.lastActivityAt ?? "") || 0;
    return tb - ta || a.id.localeCompare(b.id);
  });
}

/** How long an unexpected end stays above the closed "Earlier" list. */
const ATTENTION_MS = 48 * 60 * 60 * 1000;
const ATTENTION_MAX = 3;

type EarlierRow = {
  id: string;
  tab: string | null;
  projectKey: string;
  liveness: string;
  lastActivityAt?: string | null;
  ended?: SessionEnd | null;
  stopped?: { at: string } | null;
  resuming?: unknown;
};

/** The ended sessions that can be resumed, newest first; one project's when named. */
export function earlierForProject<T extends EarlierRow>(
  rows: readonly T[],
  project: string | null | undefined,
): T[] {
  const wanted = project ? baseProjectKey(project).toLowerCase() : null;
  return earlierNewestFirst(
    rows.filter(
      (s) =>
        Boolean(s.tab) &&
        s.liveness === "ended_resumable" &&
        (!wanted || baseProjectKey(s.projectKey || s.tab || "").toLowerCase() === wanted),
    ),
  );
}

/**
 * "Earlier" is closed until it is asked for, so what a person must not miss
 * stays above it: a session that ended by surprise in the last two days, and
 * one that is being brought back.
 */
export function earlierParts<T extends EarlierRow>(
  earlier: readonly T[],
  now = Date.now(),
): { attention: T[]; rest: T[] } {
  const attention = earlier
    .filter((s) => {
      if (s.resuming) return true;
      if (!s.ended?.unexpected && !s.stopped) return false;
      const at = Date.parse(s.ended?.at ?? s.stopped?.at ?? "");
      return Number.isFinite(at) && now - at < ATTENTION_MS;
    })
    .slice(0, ATTENTION_MAX);
  return { attention, rest: earlier.filter((s) => !attention.includes(s)) };
}
