/**
 * Every number on a drawing says where it comes from (PRD compute-continuity
 * R953): a measured one carries its source, any other is drawn with the word
 * "example" beside it. The page decides that from the block itself, so a
 * drawing cannot hold an unmarked number. Pure; types only from model.ts.
 */
import type { Block, Leaf, NumberSource, Screen, WalkPath } from "./model";

/** What a block says, without its source. */
function wordsOf(b: Leaf): string {
  switch (b.kind) {
    case "tabs":
      return b.items.join(" ");
    case "row":
      return [b.label, b.value, b.action].filter(Boolean).join(" ");
    case "choice":
      return [b.label, b.detail].filter(Boolean).join(" ");
    case "button":
    case "switch":
      return b.label;
    default:
      return b.text;
  }
}

/** A number that says something: not part of a name ("x7470"), not a step's "1." */
const NUMBER = /(?<![\p{L}\p{N}_.,:-])\p{N}+(?!\p{N}*\.\s)/u;

export const sourceOf = (b: Leaf): NumberSource | null =>
  "source" in b && b.source ? b.source : null;

export const isExample = (b: Leaf): boolean => sourceOf(b) === null && NUMBER.test(wordsOf(b));

const leavesOf = (b: Block): Leaf[] => (b.kind === "card" ? b.blocks : [b]);

/** The measured numbers of a screen, each with where it comes from. */
export function measuredOn(screen: Screen): Array<{ words: string; source: NumberSource }> {
  return screen.blocks.flatMap(leavesOf).flatMap((b) => {
    const source = sourceOf(b);
    return source ? [{ words: wordsOf(b), source }] : [];
  });
}

/**
 * A model may redraw a screen; it has measured nothing. A source stays only on
 * the words it stood on before. Anything else becomes an example again.
 */
export function keepSources(was: WalkPath | null, next: WalkPath): WalkPath {
  const key = (words: string, source: NumberSource) =>
    JSON.stringify([words, source.what, source.period, source.readAt, source.href ?? null]);
  const known = new Set(
    [was?.phone, was?.desktop].flatMap((s) =>
      s ? measuredOn(s).map((m) => key(m.words, m.source)) : [],
    ),
  );
  const leaf = (b: Leaf): Leaf => {
    if (!("source" in b) || !b.source || known.has(key(wordsOf(b), b.source))) return b;
    const { source: _invented, ...rest } = b;
    return rest;
  };
  const screen = (s: Screen): Screen => ({
    blocks: s.blocks.map((b) =>
      b.kind === "card" ? { ...b, blocks: b.blocks.map(leaf) } : leaf(b),
    ),
  });
  return {
    ...next,
    phone: screen(next.phone),
    ...(next.desktop ? { desktop: screen(next.desktop) } : {}),
  };
}
