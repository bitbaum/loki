/**
 * A branch's whole history, for the PRD page (R5.6.2, R119). Git keeps every
 * merge, so nothing is copied into a table: the newest pages are read at once,
 * the older ones behind the answer, and what was read stays in memory. After
 * that only new commits are asked for. Until the older ones are in, `complete`
 * is false and the page says so.
 *
 * A whole history is also kept on the server's disk: every release starts a new
 * process, and until it had read everything again Loki said 88 items were built
 * where 138 were, to people and to the AI tools that build the next one
 * (26 Dec 2026).
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { lokiStateFile } from "@/lib/agent-execution/state-dir";
import { COMMIT_PAGE_SIZE, readCommitPage, type BranchCommit } from "./mirror";

type Fetcher = typeof fetch;

/** Read before the page answers. */
const FIRST_PAGES = 8;
/** A history longer than this many pages is read this far and called incomplete. */
const PAGES_MAX = 200;
const AT_ONCE = 4;
const KEPT_BRANCHES = 40;

export type BranchHistory = {
  commits: readonly BranchCommit[];
  complete: boolean;
  /** Older commits are still coming in. False too when PAGES_MAX ended it. */
  reading: boolean;
};

type Kept = {
  commits: BranchCommit[];
  complete: boolean;
  reading: Promise<void> | null;
  /** PAGES_MAX was reached: what is here is all that is read. */
  ended?: boolean;
  /** The newest commit of what is on the disk. */
  saved?: string;
};
const kept = new Map<string, Kept>();

export function clearHistory(): void {
  kept.clear();
}

/** Raise it when mirror.ts reads something else out of a commit. */
const FORMAT = 1;

/** By whose access it was read, as in memory: nobody is shown another's. */
const fileOf = (key: string) =>
  lokiStateFile(
    `prd-history/${createHash("sha256").update(`${FORMAT} ${key}`).digest("hex")}.json`,
  );

async function fromDisk(key: string): Promise<Kept | null> {
  try {
    const commits = JSON.parse(await readFile(fileOf(key), "utf8")) as BranchCommit[];
    if (!Array.isArray(commits) || typeof commits[0]?.sha !== "string") return null;
    return { commits, complete: true, reading: null, saved: commits[0].sha };
  } catch {
    return null;
  }
}

/** Only a whole history. One that cannot be written is read again next time. */
async function toDisk(key: string, entry: Kept): Promise<void> {
  const newest = entry.commits[0]?.sha;
  if (!entry.complete || !newest || entry.saved === newest) return;
  if (entry.commits.length <= COMMIT_PAGE_SIZE) return;
  entry.saved = newest;
  const file = fileOf(key);
  const part = `${file}.${randomUUID()}.part`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(part, JSON.stringify(entry.commits), { mode: 0o600 });
    await rename(part, file);
  } catch (e) {
    console.warn("[prd] the history could not be kept on disk:", e);
  }
}

/** One save after another: an older one never lands on a newer one. */
let saving: Promise<void> = Promise.resolve();
const keep = (key: string, entry: Kept) => (saving = saving.then(() => toDisk(key, entry)));
/** Resolves when everything asked to be kept so far is on the disk. */
export const historyKept = (): Promise<void> => saving;

/** One page, asked once more when it fails: one lost answer ended the reading. */
const readPage = async (repoPath: string, branch: string, page: number, fetcher: Fetcher) =>
  (await readCommitPage(repoPath, branch, page, fetcher)) ??
  (await readCommitPage(repoPath, branch, page, fetcher));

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
    if (count <= 0) {
      into.ended = lastPage === PAGES_MAX;
      return;
    }
    const pages = await Promise.all(
      Array.from({ length: count }, (_, i) => readPage(repoPath, branch, from + i, fetcher)),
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

  let entry = kept.get(key) ?? (await fromDisk(key)) ?? undefined;
  const known = entry ? new Set(entry.commits.map((c) => c.sha)) : null;
  if (entry && known && newest.some((c) => known.has(c.sha))) {
    entry.commits.unshift(...newest.filter((c) => !known.has(c.sha)));
    kept.set(key, entry);
  } else {
    // Never read, or more came in than one page holds: read from the top.
    entry = { commits: newest, complete: newest.length < COMMIT_PAGE_SIZE, reading: null };
    if (kept.size >= KEPT_BRANCHES) kept.delete(kept.keys().next().value!);
    kept.set(key, entry);
    await readOlder(entry, repoPath, branch, FIRST_PAGES, fetcher);
  }
  if (!entry.complete && !entry.ended && !entry.reading) {
    const reading = entry;
    entry.reading = readOlder(reading, repoPath, branch, PAGES_MAX, fetcher)
      .then(() => keep(key, reading))
      .catch(() => undefined)
      .finally(() => {
        reading.reading = null;
      });
  }
  void keep(key, entry);
  return { commits: [...entry.commits], complete: entry.complete, reading: entry.reading !== null };
}
