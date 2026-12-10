/**
 * Reads a project's PRD and the evidence of its build from the source mirror
 * (redesign PRD 9A): the PRD file, the commits merged into the batch branch,
 * the branches still open, the walk folders, and the checks on a merge commit.
 *
 * The mirror answers these to anyone, so the PRD page needs no token and
 * works the same for every project. Pull requests themselves are not on the
 * mirror (it carries git refs only); a squash merge leaves the item's ID and
 * the pull request's number in the commit's first line, and that line is the
 * evidence read here.
 *
 * Every function takes the fetcher, so tests run without a network.
 */
import { SOURCE_MIRROR } from "@/lib/register/repo-records";
import { itemIdsOf, type PrdPullRequest, type PrdTestResult, type PrdWalk } from "./status";

type Fetcher = typeof fetch;

const API = `${SOURCE_MIRROR}/api/v1/repos`;
/** One slow mirror must not hold a page: each read gives up after this long. */
const READ_TIMEOUT_MS = 8_000;
/** How far back on the batch branch to look for merges, in commits. */
const COMMIT_PAGES = 4;
const PAGE_SIZE = 100;

async function getJson<T>(url: string, fetcher: Fetcher): Promise<T | null> {
  try {
    const res = await fetcher(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function getText(url: string, fetcher: Fetcher): Promise<string | null> {
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

const enc = (path: string) => path.split("/").map(encodeURIComponent).join("/");

type ContentEntry = { name: string; type: string; sha: string };

/** The branch a batch is built on: `next` when the repository has one, else its default branch. */
export async function readBatchBranch(
  repoPath: string,
  fetcher: Fetcher = fetch,
): Promise<string | null> {
  const next = await getJson<{ name: string }>(`${API}/${repoPath}/branches/next`, fetcher);
  if (next?.name) return next.name;
  const repo = await getJson<{ default_branch?: string }>(`${API}/${repoPath}`, fetcher);
  return repo?.default_branch ?? null;
}

export type PrdFileRef = { slug: string; file: string; path: string };

/**
 * Which file in a PRD folder is the PRD: `PRD.md`, else the shortest name
 * that ends in `PRD.md`. Kept versions (`…PRD.v4-1255.md`) and everything
 * else in the folder are not it.
 */
export function pickPrdFile(names: string[]): string | null {
  const exact = names.find((n) => /^prd\.md$/i.test(n));
  if (exact) return exact;
  const candidates = names.filter((n) => /prd\.md$/i.test(n)).sort((a, b) => a.length - b.length);
  return candidates[0] ?? null;
}

/** The PRDs a repository keeps under `docs/prd/<slug>/`, on the given branch. */
export async function listPrds(
  repoPath: string,
  ref: string,
  fetcher: Fetcher = fetch,
): Promise<PrdFileRef[]> {
  const folders = await getJson<ContentEntry[]>(
    `${API}/${repoPath}/contents/docs/prd?ref=${encodeURIComponent(ref)}`,
    fetcher,
  );
  if (!Array.isArray(folders)) return [];
  const found: PrdFileRef[] = [];
  for (const folder of folders.filter((e) => e.type === "dir")) {
    const files = await getJson<ContentEntry[]>(
      `${API}/${repoPath}/contents/docs/prd/${enc(folder.name)}?ref=${encodeURIComponent(ref)}`,
      fetcher,
    );
    if (!Array.isArray(files)) continue;
    const file = pickPrdFile(files.filter((e) => e.type === "file").map((e) => e.name));
    if (file) found.push({ slug: folder.name, file, path: `docs/prd/${folder.name}/${file}` });
  }
  return found;
}

export function readPrdFile(
  repoPath: string,
  ref: string,
  path: string,
  fetcher: Fetcher = fetch,
): Promise<string | null> {
  return getText(`${SOURCE_MIRROR}/${repoPath}/raw/branch/${enc(ref)}/${enc(path)}`, fetcher);
}

type MirrorCommit = {
  sha: string;
  html_url?: string;
  created?: string;
  commit?: { message?: string; committer?: { date?: string } };
};

/**
 * Merges into the batch branch that carry an item ID, newest first. A squash
 * merge's first line is the pull request's title with its number appended:
 * `[R1] One status module (#1812)`.
 */
export async function readMerged(
  repoPath: string,
  batchBranch: string,
  fetcher: Fetcher = fetch,
): Promise<PrdPullRequest[]> {
  const merged: PrdPullRequest[] = [];
  for (let page = 1; page <= COMMIT_PAGES; page++) {
    const commits = await getJson<MirrorCommit[]>(
      `${API}/${repoPath}/commits?sha=${encodeURIComponent(batchBranch)}&limit=${PAGE_SIZE}&page=${page}&stat=false&verification=false&files=false`,
      fetcher,
    );
    if (!Array.isArray(commits) || commits.length === 0) break;
    for (const c of commits) {
      const title = (c.commit?.message ?? "").split("\n")[0];
      if (itemIdsOf({ title, branch: "" }).length === 0) continue;
      const number = /\(#(\d+)\)\s*$/.exec(title);
      merged.push({
        number: number ? Number(number[1]) : null,
        title,
        branch: "",
        base: batchBranch,
        state: "merged",
        draft: false,
        mergeCommit: c.sha,
        mergedAt: c.commit?.committer?.date ?? c.created ?? null,
        url: c.html_url ?? null,
      });
    }
    if (commits.length < PAGE_SIZE) break;
  }
  return merged;
}

/** Pushed branches whose name carries an item ID: work that is open. */
export async function readOpenBranches(
  repoPath: string,
  batchBranch: string,
  fetcher: Fetcher = fetch,
): Promise<PrdPullRequest[]> {
  const open: PrdPullRequest[] = [];
  for (let page = 1; page <= 5; page++) {
    const branches = await getJson<Array<{ name: string }>>(
      `${API}/${repoPath}/branches?limit=${PAGE_SIZE}&page=${page}`,
      fetcher,
    );
    if (!Array.isArray(branches) || branches.length === 0) break;
    for (const b of branches) {
      if (b.name === batchBranch || itemIdsOf({ title: "", branch: b.name }).length === 0) continue;
      open.push({
        number: null,
        title: "",
        branch: b.name,
        base: batchBranch,
        state: "open",
        draft: true,
        mergeCommit: null,
        mergedAt: null,
        url: `${SOURCE_MIRROR}/${repoPath}/src/branch/${enc(b.name)}`,
      });
    }
    if (branches.length < PAGE_SIZE) break;
  }
  return open;
}

/**
 * Walk folders by item ID: `docs/walks/<set>/<ID>/…`. One listing of `docs`
 * finds the walks folder; one recursive read of that folder gives every file.
 * Returns null when the mirror could not be read (which is not "no walks").
 */
export async function readWalks(
  repoPath: string,
  ref: string,
  fetcher: Fetcher = fetch,
): Promise<Record<string, PrdWalk> | null> {
  const docs = await getJson<ContentEntry[]>(
    `${API}/${repoPath}/contents/docs?ref=${encodeURIComponent(ref)}`,
    fetcher,
  );
  if (!Array.isArray(docs)) return null;
  const walksDir = docs.find((e) => e.type === "dir" && e.name === "walks");
  if (!walksDir) return {};
  const walks: Record<string, PrdWalk> = {};
  for (let page = 1; page <= 10; page++) {
    const tree = await getJson<{
      tree?: Array<{ path: string; type: string }>;
      truncated?: boolean;
    }>(
      `${API}/${repoPath}/git/trees/${walksDir.sha}?recursive=true&per_page=1000&page=${page}`,
      fetcher,
    );
    if (!tree?.tree) return page === 1 ? null : walks;
    for (const entry of tree.tree) {
      if (entry.type !== "blob") continue;
      const [, id, ...rest] = entry.path.split("/");
      if (!id || rest.length === 0) continue;
      (walks[id] ??= { files: [] }).files.push(rest.join("/"));
    }
    if (!tree.truncated) break;
  }
  return walks;
}

/**
 * Did the checks on this commit pass? The forge's combined status: "success"
 * is a pass, "failure" or "error" a fail, and no status at all is no result.
 */
export async function readChecks(
  repoPath: string,
  commit: string,
  fetcher: Fetcher = fetch,
): Promise<PrdTestResult | null> {
  const status = await getJson<{ state?: string; total_count?: number }>(
    `${API}/${repoPath}/commits/${commit}/status`,
    fetcher,
  );
  if (!status || !status.total_count) return null;
  if (status.state === "success") return { commit, passed: true };
  if (status.state === "failure" || status.state === "error") return { commit, passed: false };
  return null;
}
