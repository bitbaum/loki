/**
 * What a build suggests the PRD should say (redesign PRD 9A.3, item R5.5).
 * While building, a session finds things the PRD gets wrong or leaves open.
 * It writes them in one file beside its status list
 * (`docs/walks/<set>/PRD-SUGGESTIONS.md`), each with its reason; the PRD page
 * shows them as suggestions.
 *
 * A suggestion never changes the PRD. Accepting one is the owner changing the
 * PRD in a new version; one that is not answered changes nothing and holds
 * nothing up. Pure: this only reads the file's text.
 */
export const PRD_SUGGESTIONS_FILE = "PRD-SUGGESTIONS.md";

export type PrdSuggestion = {
  /** Its number in the file. */
  n: number;
  /** What it is about, one line. */
  title: string;
  /** The suggestion and its reason, as written. */
  text: string;
  /** PRD items it names ("R5.6"), for showing it on them later. */
  items: string[];
};

/**
 * What an answer is kept under: the suggestion's words, not its number, which
 * moves. Two 32-bit FNV-1a runs; it only has to tell a few hundred apart.
 */
export function suggestionKey(s: Pick<PrdSuggestion, "title" | "text">): string {
  const words = `${s.title}\n${s.text}`.toLowerCase().replace(/\s+/g, " ").trim();
  const run = (seed: number) => {
    let h = seed;
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(36);
  };
  return `${run(0x811c9dc5)}${run(0x2f0b4c47)}`;
}

/** The words an accepted suggestion asks the PRD to be changed with. */
export function acceptWords(s: Pick<PrdSuggestion, "title" | "text">, max: number): string {
  const words = `Accepted from the build's suggestions: ${s.title}. ${s.text}`.trim();
  return words.length <= max ? words : `${words.slice(0, max - 1)}…`;
}

/** The status lists without the suggestions a person has answered. */
export function withoutAnswered<T extends { suggestions?: PrdSuggestion[] }>(
  lists: readonly T[],
  answered: ReadonlySet<string>,
): T[] {
  return lists.map((list) => ({
    ...list,
    suggestions: list.suggestions?.filter((s) => !answered.has(suggestionKey(s))),
  }));
}

/**
 * Reads the numbered list: `1. **Title.** The reason, over as many lines as
 * it takes.` Text before the first number (the file's own introduction) is
 * not a suggestion.
 */
export function parsePrdSuggestions(markdown: string): PrdSuggestion[] {
  const out: PrdSuggestion[] = [];
  let current: { n: number; lines: string[] } | null = null;
  const close = () => {
    if (!current) return;
    const body = current.lines.join(" ").replace(/\s+/g, " ").trim();
    const m = /^\*\*(.+?)\*\*\s*(.*)$/.exec(body);
    const title = (m ? m[1]! : (body.split(/(?<=[.?!])\s/)[0] ?? body)).replace(/[.\s]+$/, "");
    const text = (m ? m[2]! : body.slice(title.length).replace(/^[.\s]+/, "")).trim();
    if (title) {
      out.push({
        n: current.n,
        title,
        text,
        items: [...new Set(`${title} ${text}`.match(/\bR\d+(?:\.\d+[a-z]?)?\b/g) ?? [])],
      });
    }
    current = null;
  };
  for (const line of markdown.split("\n")) {
    const start = /^(\d+)\.\s+(.*)$/.exec(line);
    if (start) {
      close();
      current = { n: Number(start[1]), lines: [start[2]!] };
    } else if (current) {
      // A heading ends the list; an indented or plain line continues the item.
      if (/^#{1,6}\s/.test(line)) close();
      else current.lines.push(line.trim());
    }
  }
  close();
  return out;
}
