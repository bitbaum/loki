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
