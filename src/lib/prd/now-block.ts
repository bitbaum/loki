/**
 * The PRD's "Now" list against the pull requests (R119). On 22 Dec 2026 it
 * still called #1884 active a day after the merge. An entry that names a
 * merged pull request without saying so is pointed out on the PRD page.
 */
import type { PrdPullRequest } from "./status";

/** A line that is a heading on its own: `## Now`, `**Now (active)**`. */
const HEADING = /^(?:#{1,6}\s+(.+?)|\*\*([^*]+)\*\*:?)\s*$/;

/** The entries under "Now", each with its follow-on lines. Empty without one. */
export function nowEntries(markdown: string): string[] {
  const entries: string[] = [];
  let inside = false;
  for (const line of markdown.split("\n")) {
    const heading = HEADING.exec(line);
    if (heading) {
      if (inside) break;
      // "Now / Next / Later" is the block that holds the list, not the list.
      inside = /^\**Now\b(?!\s*[/,])/i.test((heading[1] ?? heading[2])!.trim());
      continue;
    }
    if (!inside || !line.trim()) continue;
    if (/^(?:\d+[.)]|[-*])\s/.test(line) || entries.length === 0) entries.push(line.trim());
    else entries[entries.length - 1] += ` ${line.trim()}`;
  }
  return entries;
}

export function staleNowEntries(
  entries: readonly string[],
  pullRequests: readonly Pick<PrdPullRequest, "number" | "state">[],
): string[] {
  const merged = new Set(
    pullRequests.flatMap((pr) => (pr.state === "merged" && pr.number ? [pr.number] : [])),
  );
  return entries.flatMap((entry) => {
    if (/\b(?:merged|live|done)\b/i.test(entry)) return [];
    const named = [...new Set([...entry.matchAll(/#(\d+)\b/g)].map((m) => Number(m[1])))];
    const over = named.filter((n) => merged.has(n));
    if (over.length === 0) return [];
    const list = over.map((n) => `#${n}`).join(", ");
    return [
      `"Now" still lists ${list} as open work, and ${over.length === 1 ? "it is" : "they are"} merged.`,
    ];
  });
}
