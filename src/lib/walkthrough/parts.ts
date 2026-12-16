/**
 * What the plan page needs to know about a path without the checking library:
 * names for the parts of a screen, which parts a change touched, the words for
 * a status, and the tally. Types only from model.ts, so the page does not
 * download the validator.
 */
import type { Block, PathStatus, Screen, WalkPath } from "./model";

export const STATUS_WORDS: Record<PathStatus, string> = {
  live: "Works",
  built: "Built, proof missing",
  building: "Being built",
  "built-off": "Built, switched off",
  proposal: "Not built",
};

const quote = (s: string) => `“${s.length > 32 ? `${s.slice(0, 31).trimEnd()}…` : s}”`;

/**
 * A part named the way a person would point at it: "the “Publish it” button",
 * not "part 6". Used in the box's label and in "what changed".
 */
export function partName(block: Block): string {
  switch (block.kind) {
    case "title":
      return `the title ${quote(block.text)}`;
    case "big":
      return `the headline ${quote(block.text)}`;
    case "text":
      return `the line ${quote(block.text)}`;
    case "code":
      return "the code";
    case "tabs":
      return `the ${block.items.join(" / ")} tabs`;
    case "row":
      return `the ${quote(block.label)} row`;
    case "button":
      return `the ${quote(block.label)} button`;
    case "choice":
      return `the ${quote(block.label)} option`;
    case "switch":
      return `the ${quote(block.label)} switch`;
    case "card": {
      const first = block.blocks.find(
        (b) => b.kind === "row" || b.kind === "title" || b.kind === "big" || b.kind === "text",
      );
      const label =
        first?.kind === "row" ? first.label : first && "text" in first ? first.text : null;
      return label ? `the ${quote(label)} card` : "this card";
    }
  }
}

/**
 * The places on a screen whose content is new. A part that only moved because
 * a line was added above it is the same part and is not marked: walked on
 * 16 Dec 2026, adding one line outlined the button under it as changed too.
 */
export function changedPlaces(was: Screen, now: Screen): number[] {
  const before = new Map<string, number>();
  for (const b of was.blocks) {
    const key = JSON.stringify(b);
    before.set(key, (before.get(key) ?? 0) + 1);
  }
  const out: number[] = [];
  now.blocks.forEach((b, i) => {
    const key = JSON.stringify(b);
    const left = before.get(key) ?? 0;
    if (left > 0) before.set(key, left - 1);
    else out.push(i);
  });
  return out;
}

/** One line for what a change did, naming the parts as they are now. */
export function changeLine(was: Screen, now: Screen): string {
  const places = changedPlaces(was, now);
  const removed = was.blocks.length - now.blocks.length;
  if (places.length === 0)
    return removed > 0 ? "Removed a part." : "Nothing on this screen changed.";
  const names = places.slice(0, 2).map((i) => partName(now.blocks[i]!));
  const more = places.length - names.length;
  return `Changed ${names.join(" and ")}${more > 0 ? ` and ${more} more` : ""}.`;
}

export type PlanFilter = "needs-you" | "not-built" | "built" | "works" | "all";

/** Which pieces a filter shows. "Needs you" is a piece with a question still open. */
export function inFilter(path: WalkPath, filter: PlanFilter): boolean {
  if (filter === "all") return true;
  if (filter === "needs-you") return !!path.ask;
  if (filter === "works") return path.status === "live";
  // Built and not yet proven or switched on: neither "works" nor "not built".
  if (filter === "built") return path.status === "built" || path.status === "built-off";
  return path.status === "proposal" || path.status === "building";
}

export function countFor(paths: readonly WalkPath[], filter: PlanFilter): number {
  return paths.filter((p) => inFilter(p, filter)).length;
}
