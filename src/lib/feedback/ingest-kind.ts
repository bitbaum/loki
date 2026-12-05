/**
 * Two reads of a note at ingest, both pure and cheap (no model):
 *
 *  - a QUESTION ("how do I…", "does it…?") is not a change request: it is
 *    stored and listed quietly, never a Telegram card;
 *  - a NEAR-DUPLICATE of an open request on the same page is the same ask:
 *    the second sender follows the first request (duplicate_count) instead of
 *    filing another, and G sees one card with "3 people".
 */
const QUESTION_START =
  /^(?:how|what|why|when|where|who|which|can i|could i|can you tell|do you|does it|does this|is it|is there|are there|kann ich|wie |was |warum|wann|wo |gibt es|come |cosa |perché|quando|dove|posso|c['’]è|comment |pourquoi|quand |où |est-ce|puis-je|y a-t-il)/i;
const CHANGE_VERBS =
  /\b(?:please|replace|change|make|add|remove|fix|move|update|should|must|need|want|ersetze|ändere|mach|füge|entferne|sollte|möchte|vorrei|cambia|aggiungi|togli|sostituisci|voudrais|change|ajoute|enlève|remplace)\b/i;

export type NoteKind = "change" | "question";

export function classifyKind(text: string): NoteKind {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return "change";
  const startsAsking = QUESTION_START.test(t);
  const endsAsking = /\?\s*$/.test(t);
  // "Can you make the button blue?" asks for a change; "How do I log in?" does not.
  if (CHANGE_VERBS.test(t)) return "change";
  return startsAsking || endsAsking ? "question" : "change";
}

const STOP = new Set(
  "the a an and or to of in on at it is be this that with for my our your please der die das und ein eine il la le un una de les des du pour".split(
    " ",
  ),
);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

/** Jaccard similarity of the meaningful words, 0..1. */
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both += 1;
  return both / (x.size + y.size - both);
}

export const NEAR_DUPLICATE_AT = 0.6;
export const isNearDuplicate = (a: string, b: string) =>
  similarity(a, b) >= NEAR_DUPLICATE_AT && Math.min(words(a).size, words(b).size) >= 3;
