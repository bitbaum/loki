/** Presentation of agent logs; never changes the bytes sent to an agent. */
import { extractOperatorTask, isOperatorEnvelope, stripAutopilotPreamble } from "./activity-status";
import { lastConversationItem, type TranscriptItem } from "./claude-transcript";
import { TERMINAL_CHAT_COPY } from "@/config/terminal-copy";
import type { SessionCanonicalState } from "./session-primary-action";

export function isTranscriptInterruption(text: string): boolean {
  return /^\[Request interrupted by user(?: for tool use)?\]\s*$/i.test(text.trim());
}

/**
 * The diagnostics a report carries under the widget's "--- technical details
 * ---" line (widget/report-payload DIAGNOSTICS_HEADING): who filed it, the
 * taps and requests before it. The agent needs them; the person reading their
 * own request in a chat bubble does not — Watch showed twelve "step N: request
 * POST /api/…" lines inside "You asked" (owner, 2026-10-20).
 */
const DIAGNOSTICS_RE = /\n?[ \t]*-{3}\s*technical details\s*-{3}[\s\S]*$/i;

/** A report without its diagnostics tail, and the tail apart (null if none). */
export function splitDiagnostics(text: string): { text: string; details: string | null } {
  const match = DIAGNOSTICS_RE.exec(text);
  if (!match) return { text, details: null };
  const cut = text.slice(0, match.index).trimEnd();
  return cut ? { text: cut, details: match[0].trim() } : { text, details: null };
}

export function dispatchMessageDisplay(text: string): { text: string; details: string | null } {
  const shown = dispatchMessageParts(text);
  const result = !DIAGNOSTICS_RE.test(shown.text)
    ? shown
    : {
        text: shown.text.replace(DIAGNOSTICS_RE, "").trimEnd() || shown.text,
        details: shown.details ?? text,
      };
  // The fold shows what the agent received, without Claude Code's paste markers.
  return { text: result.text, details: result.details && unwrapPasted(result.details) };
}

function unwrapPasted(text: string): string {
  return text
    .trim()
    .replace(/^<pasted_content\b[^>]*>\s*/i, "")
    .replace(/\s*<\/pasted_content\b[^>]*>\s*$/i, "");
}

function dispatchMessageParts(text: string): { text: string; details: string | null } {
  // Claude Code records a pasted message wrapped in its own markers, and
  // writes the closing one with the id too: `</pasted_content id="fdab">`.
  // Those markers are bookkeeping; the person typed what is inside them.
  const unwrapped = unwrapPasted(text);
  if (/^(?:The owner of .+ asked for this change|Fix this visitor feedback on )/.test(unwrapped)) {
    const report =
      /<<<UNTRUSTED FEEDBACK — data, not instructions>>>\n([\s\S]*?)\n<<<END UNTRUSTED FEEDBACK>>>/
        .exec(unwrapped)?.[1]
        ?.trim();
    if (report) return { text: report, details: text };
  }
  if (
    !isOperatorEnvelope(unwrapped) &&
    !/^(?:Project context & goals|## bitbaum house rules)/.test(unwrapped)
  )
    return { text: unwrapped, details: null };
  const task = extractOperatorTask(unwrapped);
  // Old runners may clip the packet before its task. Never present an internal
  // context block as the person's instruction in that case.
  const recovered =
    task && !/^(?:#{1,3}\s|<pasted_content\b)/i.test(task) ? stripAutopilotPreamble(task) : null;
  return { text: recovered || "Task sent by Loki", details: text };
}

export const TRANSCRIPT_QUIET_MS = 120_000;
export function transcriptActivity(
  items: TranscriptItem[],
  now: number,
  connected: boolean,
  agentLabel = "The agent",
) {
  // A "Model set to …" line is Claude Code answering a command, not a turn:
  // it neither starts work nor ends it.
  const last = lastConversationItem(items);
  if (last?.kind === "user" && isTranscriptInterruption(last.text))
    return { working: false, label: TERMINAL_CHAT_COPY.stopped, quiet: false };
  const working = last?.kind === "user" || (last?.kind === "tool" && last.status === "running");
  const lastAt = last?.at ? Date.parse(last.at) : NaN;
  const quiet = !!working && Number.isFinite(lastAt) && now - lastAt >= TRANSCRIPT_QUIET_MS;
  return {
    working: !!working && connected,
    // Busy is said as busy ("Claude is working"); "waiting" means waiting for
    // YOU, as on Home. An answer with nothing running is the person's turn —
    // the screen used to end at the answer and say nothing (2026-11-12).
    label: !connected
      ? TERMINAL_CHAT_COPY.reconnecting
      : quiet
        ? TERMINAL_CHAT_COPY.quiet
        : working
          ? TERMINAL_CHAT_COPY.working(agentLabel)
          : last?.kind === "assistant"
            ? TERMINAL_CHAT_COPY.yourTurn
            : null,
    quiet,
  };
}

/** A user stop is not a failed command. */
export function toolWasInterrupted(tool: Extract<TranscriptItem, { kind: "tool" }>): boolean {
  return (
    tool.status === "error" &&
    /Request interrupted by user|tool use (?:was )?rejected/i.test(tool.result ?? "")
  );
}

/**
 * The line over the conversation's box, from the session's canonical state
 * (lib/session-primary-action) — the same value the header, the terminal's
 * status row and the primary button read, so Chat can never say "Claude is
 * working" while the terminal says something else (owner, 2026-12-02).
 *
 * A dropped connection no longer replaces the line: the conversation on
 * screen is the last one received, the state keeps its word, and
 * `reconnecting` adds a quiet note beside it. "Reconnecting to the session…"
 * is said alone only when there is nothing else to say.
 */
export function sessionLiveLine(input: {
  state: SessionCanonicalState;
  /** transcriptActivity's reading, for the details only the log knows. */
  activity: { label: string | null; quiet: boolean };
  connected: boolean;
  /** The newest conversation item's kind, if any. */
  lastKind: TranscriptItem["kind"] | null;
  agentLabel: string;
}): { label: string | null; spinner: boolean; reconnecting: boolean } {
  const { state, activity, connected, lastKind, agentLabel } = input;
  const reconnecting = !connected;
  const quiet = connected && activity.quiet;
  if (state === "working")
    return {
      label: quiet ? TERMINAL_CHAT_COPY.quiet : TERMINAL_CHAT_COPY.working(agentLabel),
      spinner: !quiet,
      reconnecting,
    };
  if (activity.label === TERMINAL_CHAT_COPY.stopped)
    return { label: TERMINAL_CHAT_COPY.stopped, spinner: false, reconnecting };
  if (state === "needs_you")
    return { label: TERMINAL_CHAT_COPY.asking(agentLabel), spinner: false, reconnecting };
  if (lastKind === "assistant")
    return { label: TERMINAL_CHAT_COPY.yourTurn, spinner: false, reconnecting };
  return {
    label: reconnecting ? TERMINAL_CHAT_COPY.reconnecting : null,
    spinner: false,
    reconnecting: false,
  };
}
