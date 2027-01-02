/** Presentation of agent logs; never changes the bytes sent to an agent. */
import { extractOperatorTask, isOperatorEnvelope, stripAutopilotPreamble } from "./activity-status";
import { lastConversationItem, type TranscriptItem } from "./claude-transcript";
import { TERMINAL_CHAT_COPY } from "@/config/terminal-copy";
import { sessionStatusWords } from "@/lib/session-status";
import { EXIT_CONTRACT_PATTERN } from "@/lib/exit-contract";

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

/** Paragraphs Loki or the builder puts around a request: where the lane
 *  runs, where its standing rules are, that it is a one-off. The agent needs
 *  them; the person reading their own request does not. */
const HOUSEKEEPING_LEAD = [
  /^NOTE: you are in an isolated git worktree\b/,
  /^Standing rules for this repository are in\b/,
  /^This is a one-off session for the single request below\./,
];

/** A request this long is shown by its opening, with the rest one press away. */
export const REQUEST_FOLD_CHARS = 480;

/**
 * The request without the housekeeping around it: the lane's notes in front,
 * the exit contract behind. `peeled` says whether anything was taken off.
 */
function peelLead(text: string): string {
  const paragraphs = text.trim().split(/\n{2,}/);
  let start = 0;
  while (
    start < paragraphs.length - 1 &&
    HOUSEKEEPING_LEAD.some((re) => re.test(paragraphs[start]!.trim()))
  )
    start++;
  return paragraphs.slice(start).join("\n\n");
}

export function peelHousekeeping(text: string): { text: string; peeled: boolean } {
  const body = peelLead(text).replace(EXIT_CONTRACT_PATTERN, "").trimEnd();
  if (!body) return { text, peeled: false };
  return { text: body, peeled: body !== text.trim() };
}

/** The opening of a long request, cut at a paragraph or a sentence. */
export function foldLongRequest(text: string): { text: string; folded: boolean } {
  if (text.length <= REQUEST_FOLD_CHARS) return { text, folded: false };
  const head = text.slice(0, REQUEST_FOLD_CHARS);
  const cut = Math.max(head.lastIndexOf("\n\n"), head.lastIndexOf(". ") + 1);
  const shown = (cut > REQUEST_FOLD_CHARS / 3 ? head.slice(0, cut) : head).trimEnd();
  return { text: `${shown} …`, folded: true };
}

function dispatchMessageParts(text: string): { text: string; details: string | null } {
  // The request first, readable: housekeeping off, and a long prompt by its
  // opening. A tab used to open on a screen of rules above the one sentence
  // that said what was asked (owner, 2026-12-05).
  const unwrapped = unwrapPasted(text);
  const lead = peelLead(unwrapped);
  // The envelope reader needs the packet whole (its exit contract marks it).
  const inner = dispatchMessagePartsOf(lead, text);
  // A plain request keeps no contract tail either.
  const plain = inner.details ? inner.text : peelHousekeeping(inner.text).text;
  const folded = foldLongRequest(plain);
  const changed = lead !== unwrapped.trim() || plain !== inner.text || folded.folded;
  return { text: folded.text, details: inner.details ?? (changed ? text : null) };
}

function dispatchMessagePartsOf(
  text: string,
  /** What the agent received, whole: what the fold shows. */
  whole: string,
): { text: string; details: string | null } {
  // Claude Code records a pasted message wrapped in its own markers, and
  // writes the closing one with the id too: `</pasted_content id="fdab">`.
  // Those markers are bookkeeping; the person typed what is inside them.
  const unwrapped = unwrapPasted(text);
  if (
    /^(?:The (?:owner|client) of .+ asked for this change|Fix this visitor feedback on )/.test(
      unwrapped,
    )
  ) {
    const report =
      /<<<UNTRUSTED FEEDBACK — data, not instructions>>>\n([\s\S]*?)\n<<<END UNTRUSTED FEEDBACK>>>/
        .exec(unwrapped)?.[1]
        ?.trim();
    if (report) return { text: report, details: whole };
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
  return { text: recovered || "Task sent by Loki", details: whole };
}

export const TRANSCRIPT_QUIET_MS = 120_000;
export function transcriptActivity(
  items: TranscriptItem[],
  now: number,
  connected: boolean,
  agentLabel = "The agent",
  /** The session's screen shows a question for the person (session index
   *  `waitingReason`); "ci" is the agent waiting on its own background task. */
  waitingReason: string | null = null,
) {
  // A "Model set to …" line is Claude Code answering a command, not a turn:
  // it neither starts work nor ends it.
  const last = lastConversationItem(items);
  // What the session's own status says, in the same words (lib/session-status).
  if (
    waitingReason === "limit" ||
    waitingReason === "dialog" ||
    waitingReason === "sign_in" ||
    waitingReason === "pin"
  ) {
    const pin = waitingReason === "pin";
    return {
      working: false,
      asking: waitingReason !== "limit",
      label: sessionStatusWords({
        state: "waiting",
        waitingReason: pin ? "sign_in" : waitingReason,
        needsPin: pin,
      }),
      quiet: false,
    };
  }
  if (last?.kind === "user" && isTranscriptInterruption(last.text))
    return { working: false, asking: false, label: TERMINAL_CHAT_COPY.stopped, quiet: false };
  const working =
    !waitingReason &&
    (last?.kind === "user" || (last?.kind === "tool" && last.status === "running"));
  const lastAt = last?.at ? Date.parse(last.at) : NaN;
  const quiet = !!working && Number.isFinite(lastAt) && now - lastAt >= TRANSCRIPT_QUIET_MS;
  return {
    working: !!working && connected,
    // Busy is said as busy ("Claude is working"); "waiting" means waiting for
    // YOU, as on Home. An answer with nothing running is the person's turn —
    // the screen used to end at the answer and say nothing (2026-11-12).
    asking: connected && !!waitingReason && waitingReason !== "ci",
    label: !connected
      ? TERMINAL_CHAT_COPY.reconnecting
      : waitingReason && waitingReason !== "ci"
        ? // An open question outranks everything: it is what the session is
          // doing, whatever the conversation's last line says.
          TERMINAL_CHAT_COPY.asking(agentLabel)
        : waitingReason === "ci"
          ? TERMINAL_CHAT_COPY.working(agentLabel)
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
