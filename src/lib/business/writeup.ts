/**
 * A product's business model, written down (redesign PRD 8.2, 9.2 point 2;
 * items R16, R16.1): sections in a fixed order, each a few paragraphs and
 * the figures that bear on it. The product supplies the words and the
 * figures; this holds only the shape and the order, so every product's
 * write-up reads the same way.
 *
 * As in a presentation (./deck), a figure is never typed: it has a source,
 * and one with no reading says "Not recorded". Reusable. Pure.
 */
import type { DeckFigure } from "./deck";

export const WRITEUP_SECTIONS = [
  { id: "charge-for", title: "What we charge for" },
  { id: "how-we-charge", title: "How we charge" },
  { id: "costs", title: "What it costs us" },
  { id: "sustainable", title: "Is it sustainable" },
  { id: "who-buys", title: "Who buys" },
] as const;

export type WriteupSectionId = (typeof WRITEUP_SECTIONS)[number]["id"];

export type WriteupSection = {
  id: WriteupSectionId;
  title: string;
  paragraphs: string[];
  figures: DeckFigure[];
};

export type WriteupParts = Record<
  WriteupSectionId,
  { paragraphs: string[]; figures?: DeckFigure[] }
>;

/** The write-up, in its order. A section a product gave nothing for says so. */
export function buildWriteup(parts: WriteupParts): WriteupSection[] {
  return WRITEUP_SECTIONS.map(({ id, title }) => {
    const part = parts[id];
    const paragraphs = part.paragraphs.filter((p) => p.trim().length > 0);
    return {
      id,
      title,
      paragraphs:
        paragraphs.length > 0 || (part.figures ?? []).length > 0
          ? paragraphs
          : ["Not written yet."],
      figures: part.figures ?? [],
    };
  });
}
