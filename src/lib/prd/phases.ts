/**
 * What an item's phase cell says, as the group it is shown in. A PRD writes
 * "2", "next (right after R85)", "after R40" or "later (3)" in that cell; a
 * group per wording gave one plan 58 of them, and headed "after R40" as after
 * the release. The key of a group reads back as the same group, so an item
 * added to "next" lands in "Next". Pure.
 */
import { itemIdsIn } from "./sessions";

export type PhaseGroup = {
  key: string;
  label: string;
  /** Where the group stands on the page. */
  rank: number;
  /** Can its items be next in this build? */
  queued: boolean;
};

/** Ranks around the numbered phases, which are 100 and up. */
const NUMBERED = 100;

export function phaseGroup(cell: string, title?: string): PhaseGroup {
  const text = cell.trim();
  const group = (key: string, label: string, rank: number, queued: boolean): PhaseGroup => ({
    key,
    label,
    rank,
    queued,
  });
  if (/^\d+$/.test(text))
    return group(
      text,
      title ? `Phase ${text} · ${title}` : `Phase ${text}`,
      NUMBERED + Number(text),
      true,
    );
  if (/^before\b/i.test(text)) return group("before", "Before the build", 0, false);
  if (/^(?:now|(?:fix )?in progress)\b/i.test(text)) return group("now", "Now", 1, true);
  if (/^next\b/i.test(text)) return group("next", "Next", 2, true);
  if (/^after\s+(?:the\s+)?release\b/i.test(text))
    return group("after the release", "After the release", 100_003, false);
  if (/^after\b/i.test(text)) return group("after other items", "After other items", 100_000, true);
  if (/^later\b/i.test(text)) return group("later", "Later", 100_002, true);
  if (/^(?:done|live|shipped)\b/i.test(text))
    return group("done", "Done, by the PRD's own word", 100_004, false);
  if (/^[IVX]+$/.test(text)) return group(text, `Part ${text}`, 100_005, false);
  return group(text, text[0] ? text[0].toUpperCase() + text.slice(1) : "No phase", 100_001, true);
}

/** Items the phase cell itself puts before this one: "after R31, R32", "next (right after R85, before R92)". */
export function phaseWaitsFor(cell: string): string[] {
  const after = /\bafter\s+([^()]*?)(?=\bbefore\b|[();]|$)/gi;
  return [...new Set([...cell.matchAll(after)].flatMap((m) => itemIdsIn(m[1]!, null)))];
}

/** The groups in page order, each with its items in the order they came. */
export function groupByPhase<T extends { phase: string }>(
  items: readonly T[],
  titles: ReadonlyMap<string, string> = new Map(),
): Array<PhaseGroup & { items: T[] }> {
  const groups = new Map<string, PhaseGroup & { items: T[] }>();
  for (const item of items) {
    const g = phaseGroup(item.phase, titles.get(item.phase));
    const had = groups.get(g.key);
    if (had) had.items.push(item);
    else groups.set(g.key, { ...g, items: [item] });
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank);
}
