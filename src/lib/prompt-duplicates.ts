/**
 * Exact-duplicate saved prompts (same name + body), collapsed for display.
 *
 * Plain module, not the client section: /prompts' server page counts with the
 * same rule its section renders with, and a function exported from a
 * "use client" file cannot be called on the server.
 */

type Named = { name: string; body: string };

/** \u0000 escape, not a literal NUL: the raw byte made the file read as
 *  binary to grep, diff and most editors. */
export const dupeKey = (p: Named) => `${p.name}\u0000${p.body}`;

/**
 * Collapse exact duplicates and count how many there were.
 *
 * A smoke session once forked the same default six times and the section
 * rendered "Next Best Step" ×7, so this dedupes at render and the newest copy
 * wins (the list arrives most-recent first).
 *
 * It returns the COUNT as well, because hiding the copies silently made delete
 * look broken: the card stands for a whole group, so deleting it drew the next
 * identical row in its place and the prompt appeared to come back. Measured on
 * prod 2026-09-18: 8 rows named "Next Best Step", two groups of four, rendering
 * as two cards over a header that said "2 saved".
 */
export function collapseDuplicates<T extends Named>(
  prompts: T[],
): { visible: T[]; copies: Map<string, number> } {
  const copies = new Map<string, number>();
  for (const p of prompts) copies.set(dupeKey(p), (copies.get(dupeKey(p)) ?? 0) + 1);
  const seen = new Set<string>();
  const visible = prompts.filter((p) => {
    const key = dupeKey(p);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { visible, copies };
}

/** One prompt by the name a person reads: case and spaces do not make another. */
export const promptNameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * One entry per prompt (R145). "Next Best Step" saved four times with other
 * words each time was four rows of one name. The newest stands for it and
 * carries the earlier ones, so nothing saved is out of reach. Someone else's
 * shared prompt of the same name is its own entry. The list arrives newest
 * first.
 */
export function promptsByName<T extends Named & { own?: boolean }>(
  prompts: readonly T[],
): { prompt: T; earlier: T[] }[] {
  const out = new Map<string, { prompt: T; earlier: T[] }>();
  for (const p of collapseDuplicates([...prompts]).visible) {
    const key = p.own === false ? `theirs\u0000${dupeKey(p)}` : promptNameKey(p.name);
    const entry = out.get(key);
    if (entry) entry.earlier.push(p);
    else out.set(key, { prompt: p, earlier: [] });
  }
  return [...out.values()];
}

/** Loki's prompts without the ones the person keeps a copy of under that name. */
export function withoutOwnCopies<T extends { name: string }>(
  library: readonly T[],
  own: readonly { name: string; own?: boolean }[],
): T[] {
  const mine = new Set(own.filter((p) => p.own !== false).map((p) => promptNameKey(p.name)));
  return library.filter((t) => !mine.has(promptNameKey(t.name)));
}
