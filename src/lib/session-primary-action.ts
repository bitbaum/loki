/**
 * What an open session is doing, in the canonical words, and what the ONE
 * primary button under it does — for the terminal page's chat, terminal and
 * browser views alike.
 *
 * The page used to decide this per view: the conversation view read Claude
 * Code's log and turned its send arrow into a Stop square ("Queue a message
 * for Claude…"), while the terminal view never knew the agent was busy and
 * showed "Message Claude…" with a send arrow, for the same session at the
 * same moment (live, 2026-12-01). Now every view passes what it can see into
 * this one function, and the header chip, the placeholder and the button all
 * read its answer.
 *
 * The words are the run-status SSOT's (docs/foundation/RUN-STATUS-SSOT.md,
 * CANONICAL_LABEL), and only two of the six apply to a session the person is
 * looking at: Working (the agent is generating) and Needs you (it is asking).
 * A session that answered is not "Done": Done is earned with a pull request,
 * a merge, a deploy and a live page, and a turn ending proves none of them —
 * so an answered session carries no word at all, and the button says Send.
 *
 * Pure, so the rules are pinned without a browser
 * (scripts/test/session-primary-action.ts).
 */
import {
  CANONICAL_LABEL,
  CANONICAL_STATE,
  type CanonicalState,
} from "@/lib/feedback/canonical-status";
import type { SessionStatus } from "@/lib/terminal-session-status";

/** The states a session view can be in: the SSOT's two, or nothing to say. */
export type SessionCanonicalState =
  typeof CANONICAL_STATE.WORKING | typeof CANONICAL_STATE.NEEDS_YOU | null;

export type SessionSignals = {
  /** The per-tab status Control streams (sessionStatusOf), null before it reports. */
  stream: SessionStatus | null;
  /** Read from Claude Code's own log, when a view has it: the finer signal for
   *  this exact tab, so it outranks the stream. Null where nothing reads it. */
  transcript?: { working: boolean; asking: boolean } | null;
  /** The terminal's screen is waiting on a keypress or a command (a "❯ 1."
   *  menu, a sign-in): what TerminalActions offers buttons for. */
  screenAsks?: boolean;
};

/**
 * Working ⇔ the agent is generating. Needs you ⇔ it is asking you something.
 * Otherwise null: open, nothing running, nobody waiting.
 */
export function sessionCanonicalState({
  stream,
  transcript = null,
  screenAsks = false,
}: SessionSignals): SessionCanonicalState {
  // A turn in progress outranks a stale "blocked on you" — the order Control
  // and sessionStatusOf use.
  if (transcript?.working) return CANONICAL_STATE.WORKING;
  if (screenAsks || transcript?.asking) return CANONICAL_STATE.NEEDS_YOU;
  // The log says the turn ended. A stream that still says "working" is
  // behind it (its currentPrompt clears later), so it is not believed here.
  if (transcript) return stream === "needs-you" ? CANONICAL_STATE.NEEDS_YOU : null;
  if (stream === "working") return CANONICAL_STATE.WORKING;
  if (stream === "needs-you") return CANONICAL_STATE.NEEDS_YOU;
  return null;
}

/** The status word for the header chip, from the SSOT, or null for none. */
export function sessionStateWord(state: SessionCanonicalState): string | null {
  return state ? CANONICAL_LABEL[state as CanonicalState] : null;
}

export type PrimaryKind = "send" | "stop" | "reply";

export const PRIMARY_LABEL: Record<PrimaryKind, string> = {
  send: "Send",
  stop: "Stop",
  reply: "Reply",
};

/**
 * The one button's job. Stop only while the agent works and the box is empty:
 * words typed mid-turn are sent (the agent queues them), so the slot says
 * Send. Reply while the agent is asking; Send otherwise.
 */
export function primaryAction(state: SessionCanonicalState, hasText: boolean): PrimaryKind {
  if (state === CANONICAL_STATE.WORKING) return hasText ? "send" : "stop";
  if (state === CANONICAL_STATE.NEEDS_YOU) return "reply";
  return "send";
}

/**
 * Whether the agent's last answer ends by asking the person something: its
 * last written line is a question. Claude Code's permission dialogs are not in
 * the log; the terminal view reads those off the screen (`screenAsks`).
 */
export function replyAsks(reply: string | null | undefined): boolean {
  if (!reply) return false;
  const lines = reply
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const last = lines.at(-1) ?? "";
  // A closing "?" — but not inside a URL's query or a code span's last char.
  return /\?["'”’)*_]*$/.test(last) && !/https?:\/\/\S*\?$/.test(last);
}

/**
 * The terminal view's status row. The view knows only whether its SCREEN
 * stream is arriving; what the session is doing is `sessionWord` (from
 * sessionStateWord), which leads whenever it is known. For the Heidi lane
 * on 2026-12-02 Chat said "Claude is working" while this row said "not
 * responding" — one session, two answers. A late screen with a known state
 * is now "Working · screen reconnecting…"; "not responding" is said only when
 * nothing else knows better.
 */
export function screenRowLabel({
  sessionWord,
  stalled,
  cached,
  connected,
  verb,
  typing,
}: {
  sessionWord: string | null;
  /** Connected, but no frame for a while. */
  stalled: boolean;
  /** Showing the remembered screen while the live one loads. */
  cached: boolean;
  connected: boolean;
  /** "tap" or "click", for the hint on how to type into a live screen. */
  verb: string;
  /** Keys go straight to the screen ("direct"), a press starts typing
   *  ("tap"), or the screen is read-only (null). */
  typing: "direct" | "tap" | null;
}): string {
  const live =
    typing === "direct"
      ? `live · ${verb} to focus, type directly`
      : typing === "tap"
        ? `live · ${verb} the screen to type`
        : "live";
  const screen = stalled
    ? sessionWord
      ? "screen reconnecting…"
      : "not responding"
    : cached
      ? "last screen · updating…"
      : connected
        ? live
        : "connecting…";
  return sessionWord ? `${sessionWord} · ${screen}` : screen;
}
