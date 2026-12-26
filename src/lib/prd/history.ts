/**
 * A branch's whole history, for the PRD page (R5.6.2, R119). Git keeps every
 * merge, so nothing is copied into a table: the newest pages are read at once,
 * the older ones behind the answer, and what was read stays in memory. After
 * that only new commits are asked for. Until the older ones are in, `complete`
 * is false and the page says so.
 */
import { COMMIT_PAGE_SIZE, readCommitPage, type BranchCommit } from "./mirror";

type Fetcher = typeof fetch;

/** Read before the page answers. */
const FIRST_PAGES = 8;
/** A history longer than this many pages is read this far and called incomplete. */
const PAGES_MAX = 200;
const AT_ONCE = 4;
const KEPT_BRANCHES = 40;

export type BranchHistory = { commits: readonly BranchCommit[]; complete: boolean };

type Kept = { commits: BranchCommit[]; complete: boolean; reading: Promise<void> | null };
const kept = new Map<string, Kept>();

export function clearHistory(): void {
  kept.clear();
}

/** Adds older pages to `into` up to `lastPage`. A page that fails ends it for now. */
async function readOlder(
  into: Kept,
  repoPath: string,
  branch: string,
  lastPage: number,
  fetcher: Fetcher,
): Promise<void> {
  while (!into.complete) {
    // From the length, not a counter: new commits push the older pages down.
    const from = Math.floor(into.commits.length / COMMIT_PAGE_SIZE) + 1;
    const count = Math.min(AT_ONCE, lastPage - from + 1);
    if (count <= 0) return;
    const pages = await Promise.all(
      Array.from({ length: count }, (_, i) => readCommitPage(repoPath, branch, from + i, fetcher)),
    );
    const had = new Set(into.commits.map((c) => c.sha));
    for (const page of pages) {
      if (!page) return;
      const fresh = page.filter((c) => !had.has(c.sha));
      for (const c of fresh) had.add(c.sha);
      into.commits.push(...fresh);
      if (page.length < COMMIT_PAGE_SIZE) {
        into.complete = true;
        return;
      }
      // A full page with nothing new: the source repeats itself. Stop asking.
      if (fresh.length === 0) return;
    }
  }
}

/** Newest first. Null when the mirror did not answer. */
export async function readHistory(
  repoPath: string,
  branch: string,
  fetcher: Fetcher = fetch,
  /** Whose access it is read with (source.ts). */
  scope = "",
): Promise<BranchHistory | null> {
  const key = `${scope}${repoPath}#${branch}`;
  const newest = await readCommitPage(repoPath, branch, 1, fetcher);
  if (!newest) return null;

  let entry = kept.get(key);
  const known = entry ? new Set(entry.commits.map((c) => c.sha)) : null;
  if (entry && known && newest.some((c) => known.has(c.sha))) {
    entry.commits.unshift(...newest.filter((c) => !known.has(c.sha)));
  } else {
    // Never read, or more came in than one page holds: read from the top.
    entry = { commits: newest, complete: newest.length < COMMIT_PAGE_SIZE, reading: null };
    if (kept.size >= KEPT_BRANCHES) kept.delete(kept.keys().next().value!);
    kept.set(key, entry);
    await readOlder(entry, repoPath, branch, FIRST_PAGES, fetcher);
  }
  if (!entry.complete && !entry.reading) {
    const reading = entry;
    entry.reading = readOlder(reading, repoPath, branch, PAGES_MAX, fetcher)
      .catch(() => undefined)
      .finally(() => {
        reading.reading = null;
      });
  }
  return { commits: [...entry.commits], complete: entry.complete };
}
