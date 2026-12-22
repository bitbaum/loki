/**
 * How a session is named and how an ended one is described in a list.
 *
 * Earlier used to show the raw brief ("Causius round 5. Read /home/ubuntu/.loki/briefs/…")
 * cut by an ellipsis, and a legacy row with no end record said only "Ended".
 * A person needs a short human title, never a file path, and the real reason
 * or an honest "reason not recorded".
 */
import { stoppedLaneShort, type BoxStopWhy } from "@/lib/agent-execution/box-watch";
import { sessionEndAction, sessionEndReason, type SessionEnd } from "@/lib/session-end";

/** "Ended, reason not recorded" — never a guessed cause. */
export const SESSION_END_REASON_UNKNOWN = "Ended, reason not recorded";

const PATH =
  /(?:^|[\s"'`(])(?:~\/|\/(?:home|Users|opt|var|tmp|usr|private)\/|[A-Za-z]:\\)[^\s"'`)]+/g;

const hhmm = (iso: string): string | null => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const h = String(d.getUTCHours()).padStart(2, "0");
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  return `${h}:${m}`;
};

/** True when the whole string is a filesystem path, not a title. */
function looksLikeFilePath(value: string): boolean {
  const t = value.trim();
  return /^(?:~\/|\/|[A-Za-z]:\\)/.test(t) || /\/(?:home|Users)\//.test(t);
}

/** The task with paths and a stored ellipsis removed. Never a file path. */
export function fullSessionTitle(raw: string | null | undefined, fallback: string): string {
  const given = raw?.replace(/\s+/g, " ").trim() ?? "";
  if (!given) return fallback;
  const stripped = given
    .replace(/\bRead\s+(?:~\/|\/|[A-Za-z]:\\)[^\s]+/gi, " ")
    .replace(PATH, " ")
    .replace(/\s+/g, " ")
    .replace(/…+$/g, "")
    .replace(/^[\s.:;,-]+|[\s.:;,-]+$/g, "")
    .trim();
  if (!stripped || looksLikeFilePath(stripped)) return fallback;
  return stripped;
}

/**
 * A short human title from the task. File paths and "Read /…" instructions
 * are stripped. The first clause is kept, cut at a word, with no ellipsis:
 * the full title is on hover, focus or tap.
 */
export function humanSessionTitle(raw: string | null | undefined, fallback: string): string {
  const full = fullSessionTitle(raw, fallback);
  if (full === fallback && !(raw ?? "").trim()) return fallback;
  let short = full
    .replace(/^[A-Z],\s+\d{1,2}\s+[A-Z][a-z]{2}:\s+/, "")
    .replace(/^["']|["']$/g, "")
    .trim();
  const clause = short.split(/\s*[:.!?]\s+/)[0]?.trim() ?? short;
  if (clause.length >= 12) short = clause;
  short = short.replace(/["']/g, "").replace(/\s+/g, " ").trim();
  if (short.length > 56) {
    const cut = short.slice(0, 56);
    const at = cut.lastIndexOf(" ");
    short = (at >= 24 ? cut.slice(0, at) : cut).trim();
  }
  if (!short || looksLikeFilePath(short)) return fallback;
  return short;
}

/** "Heidi · drills and verb forms" — project, then the short human title. */
export function sessionDisplayTitle(project: string, rawTitle: string | null | undefined): string {
  const human = humanSessionTitle(rawTitle, project);
  return human === project ? project : `${project} · ${human}`;
}

export type EarlierSessionFacts = {
  ended?: SessionEnd | null;
  stopped?: { why: BoxStopWhy; at: string } | null;
  lastActivityAt?: string | null;
};

/**
 * The line under an Earlier title: when it ended and why.
 * A legacy row with no end record says the reason was not recorded and
 * shows its last-activity time.
 */
export function earlierSessionStatus(s: EarlierSessionFacts): {
  reason: string;
  action: "Resume" | "Relaunch";
} {
  if (s.ended) {
    return { reason: sessionEndReason(s.ended), action: sessionEndAction(s.ended.why) };
  }
  if (s.stopped) {
    const at = hhmm(s.stopped.at);
    const why = stoppedLaneShort(s.stopped.why);
    return {
      reason: at ? `${why} at ${at}` : why,
      action: "Resume",
    };
  }
  const at = s.lastActivityAt ? hhmm(s.lastActivityAt) : null;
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
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : parts.join("/");
}
