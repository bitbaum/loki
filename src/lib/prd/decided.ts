/**
 * What the owner decided and no plan holds yet. A decision is a work note of
 * kind "decision" that any AI session leaves with loki_handoff_write. It waits
 * at the top of the project's PRD page until it is put in the plan or set
 * aside, and once a day one Inbox line says how many wait: a decision that
 * lives only in a chat is how a plan drifts. Pure.
 */
import { prdWhen } from "./create";
import type { WorkEntry } from "@/lib/work-handoff";

export type OpenDecision = {
  /** What its answer is kept under. */
  key: string;
  title: string;
  text: string;
  /** Who wrote it down. */
  by: string;
  /** ISO. */
  at: string;
};

/** The form's title and words, and a plan item's, end here. */
export const DECISION_TITLE_MAX = 160;
export const DECISION_WORDS_MAX = 3000;

/** A note's id as an answer's key: the letters and digits of it. */
export const decisionKey = (id: string) => id.toLowerCase().replace(/[^0-9a-z]/g, "");

const cut = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/** Its first sentence, without Markdown marks. */
export function decisionTitle(text: string): string {
  const line = text
    .trim()
    .split("\n")[0]!
    .replace(/^[#>*\-\s]+/, "")
    .replace(/\*\*/g, "");
  return cut((line.split(/(?<=[.?!])\s/)[0] ?? line).replace(/[.:\s]+$/, ""), DECISION_TITLE_MAX);
}

/** The decisions nobody answered, newest first. One that names its plan item
 *  is in the plan. */
export function openDecisions(
  notes: readonly WorkEntry[],
  answered: ReadonlySet<string>,
): OpenDecision[] {
  return notes
    .filter((n) => n.kind === "decision" && !n.item && !answered.has(decisionKey(n.id)))
    .map((n) => ({
      key: decisionKey(n.id),
      title: decisionTitle(n.text),
      text: n.text,
      by: n.speaker,
      at: n.at,
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** The words the new plan item starts with: the decision, and when it was made. */
export function decisionWords(d: Pick<OpenDecision, "text" | "at">): string {
  const when = `\n\n**Decided:** ${prdWhen(new Date(d.at))}`;
  return `${cut(d.text.trim(), DECISION_WORDS_MAX - when.length)}${when}`;
}

export type DecisionLine = { title: string; description: string; count: number; newest: string };

/** One Inbox line for all projects; null when every decision has its place. */
export function decisionLine(
  open: ReadonlyArray<{ project: string; decisions: readonly OpenDecision[] }>,
): DecisionLine | null {
  const waiting = open.filter((p) => p.decisions.length > 0);
  const all = waiting.flatMap((p) => p.decisions);
  if (all.length === 0) return null;
  const count = all.length;
  return {
    title: `${count === 1 ? "1 decision is" : `${count} decisions are`} not in a plan yet`,
    description: `${waiting
      .map((p) => `${p.project}: ${p.decisions.length}`)
      .slice(0, 6)
      .join(", ")}. The newest: “${cut(all.reduce((a, b) => (b.at > a.at ? b : a)).title, 120)}”.`,
    count,
    newest: all.reduce((a, b) => (b.at > a.at ? b : a)).at,
  };
}

/** A line the owner put away returns only for a decision made after that. */
export function mayRaiseDecisions(
  before: ReadonlyArray<{ dismissedAt: Date | null }>,
  newest: string,
): boolean {
  return !before.some((a) => a.dismissedAt && a.dismissedAt.getTime() >= Date.parse(newest));
}
