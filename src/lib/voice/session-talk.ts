/**
 * One session by ear (R60): which answer a spoken sentence means, and what is
 * worth saying when the session moves on. Pure; the doing is in
 * hooks/use-session-talk.
 */
import type { SessionChoice, SessionQuestion } from "@/lib/session-question";
import type { SessionNow } from "@/lib/session-now";
import { normalizeUtterance, parseApprovalTarget } from "./commands";
import { excerptForSpeech } from "./briefing";

const YES = /^(?:yes|yeah|yep|approve|approved|allow|accept|confirm|do it|go ahead|ok|okay)\b/;
const NO = /^(?:no|nope|deny|denied|reject|decline|refuse|cancel|don't|do not)\b/;
const YES_LABEL = /^(?:yes|allow|approve|accept|proceed|run)\b/i;
const NO_LABEL = /^(?:no|deny|reject|decline|cancel|don't|do not)\b/i;
/** A choice that says yes to more than this one question. */
const LASTING = /\b(?:always|don't ask|do not ask|all|every|session|remember)\b/i;

/**
 * The choice a sentence means, or null: never a guess. "Approve" is a yes to
 * this one question; an answer that lasts is only given by its number.
 */
export function spokenChoice(
  text: string,
  choices: readonly SessionChoice[],
): SessionChoice | null {
  const said = normalizeUtterance(text);
  const exact = choices.filter((c) => normalizeUtterance(c.label) === said);
  if (exact.length === 1) return exact[0]!;
  const numbered = said.match(
    /^(?:(?:the|number|option|choice|answer|take|pick) )*(\S+)(?: one)?$/,
  );
  if (numbered) {
    const target = parseApprovalTarget(numbered[1]!);
    if (!target.all && target.index !== null) return choices.at(target.index) ?? null;
  }
  // "Yes, but use the other folder" is more than a yes.
  if (said.split(" ").length > 4) return null;
  const label = YES.test(said) ? YES_LABEL : NO.test(said) ? NO_LABEL : null;
  if (!label) return null;
  const fits = choices.filter((c) => label.test(c.label) && !LASTING.test(c.label));
  return fits.length === 1 ? fits[0]! : null;
}

/** The question with its numbered answers, to be read aloud. */
export function questionAloud(q: SessionQuestion): string {
  const asks = excerptForSpeech(q.lines.slice(-4).join(" "), 300);
  const answers = q.choices.map((c, i) => `${i + 1}: ${excerptForSpeech(c.label, 100)}.`).join(" ");
  return `It asks: ${asks} ${answers} Say approve, deny or a number.`;
}

export type Heard = Pick<SessionNow, "now" | "needs"> & { state: string };

/** What to say when a session moved from one reading to the next. */
export function sessionMoved(
  before: Heard | null,
  after: Heard | null,
  importantOnly: boolean,
): string | null {
  if (!after) return before ? "The session has ended." : null;
  if (!before) return null;
  if (after.state !== before.state) {
    if (after.state === "idle" || after.state === "done")
      return "It finished and is not working now. Say details to hear its last answer.";
    if (importantOnly && !after.needs) return null;
    return [after.now, after.needs].filter(Boolean).join(" ");
  }
  if (after.needs && after.needs !== before.needs) return after.needs;
  return !importantOnly && after.now !== before.now ? after.now : null;
}
