/**
 * A presentation, as data (redesign PRD 9.2 point 5; items R16, R16.1): a
 * deck is slides; a slide is a few words and, where it states a number, a
 * figure that comes from a source and links to it. Numbers are never typed
 * into a slide: a slide names a figure by key, and the product supplies the
 * figure when the deck is shown. A figure the product cannot supply reads
 * "Not recorded" on the slide; it is never left out silently and never zero.
 *
 * Reusable: nothing here is a product's. Pure.
 */
export type DeckAudience = "investors" | "customers";

export type DeckFigure = {
  label: string;
  /** As shown; null when there is no reading. */
  value: string | null;
  /** Where it comes from, in words. */
  source: string;
  /** Where that can be opened, when it can. */
  href?: string;
};

export type DeckSlide = {
  /** The small line above the title. */
  kicker?: string;
  title: string;
  /** Paragraphs. */
  body?: readonly string[];
  bullets?: readonly string[];
  /** Keys of the figures this slide shows. */
  figures?: readonly string[];
  /** The opening slide: drawn large, with the mark's rings and the floor. */
  cover?: boolean;
};

export type DeckDefinition = {
  slug: string;
  title: string;
  audience: DeckAudience;
  /** A draft is the owner's to finish; it is listed as one. */
  status: "ready" | "draft";
  slides: readonly DeckSlide[];
};

export type ResolvedSlide = Omit<DeckSlide, "figures"> & { figures: DeckFigure[] };
export type ResolvedDeck = Omit<DeckDefinition, "slides"> & { slides: ResolvedSlide[] };

export const NOT_RECORDED = "Not recorded";

/** The deck with every figure it names filled in, or said to be not recorded. */
export function resolveDeck(
  deck: DeckDefinition,
  figures: Readonly<Record<string, DeckFigure>>,
): ResolvedDeck {
  return {
    ...deck,
    slides: deck.slides.map((slide) => ({
      ...slide,
      figures: (slide.figures ?? []).map(
        (key) =>
          figures[key] ?? {
            label: key,
            value: null,
            source: "No source supplies this figure yet.",
          },
      ),
    })),
  };
}

/** The figure keys a deck names that the product does not supply. */
export function missingFigures(
  deck: DeckDefinition,
  figures: Readonly<Record<string, unknown>>,
): string[] {
  const named = new Set(deck.slides.flatMap((s) => s.figures ?? []));
  return [...named].filter((key) => !(key in figures));
}

export const AUDIENCE_WORD: Record<DeckAudience, string> = {
  investors: "Investors",
  customers: "Customers",
};

/** "Investors · 9 slides", or "Customers · draft · 6 slides". */
export function deckLine(deck: Pick<DeckDefinition, "audience" | "status" | "slides">): string {
  const n = deck.slides.length;
  return [
    AUDIENCE_WORD[deck.audience],
    deck.status === "draft" ? "draft" : null,
    `${n} ${n === 1 ? "slide" : "slides"}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A digit in a slide's own words is a number someone typed. Returns the
 * slides that have one (a year, a count, a price): the registry's test fails
 * on any, so a figure can only reach a slide through its source.
 */
export function typedNumbers(deck: DeckDefinition): Array<{ slide: number; text: string }> {
  const found: Array<{ slide: number; text: string }> = [];
  deck.slides.forEach((slide, i) => {
    for (const text of [
      slide.kicker,
      slide.title,
      ...(slide.body ?? []),
      ...(slide.bullets ?? []),
    ]) {
      if (text && /\d/.test(text)) found.push({ slide: i + 1, text });
    }
  });
  return found;
}
