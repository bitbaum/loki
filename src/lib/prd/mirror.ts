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
import { PRD_SUGGESTIONS_FILE } from "./suggestions";
import { GITHUB_API_BASE } from "@/lib/github-api";
import { createGithubCheckReader, permitGithubEvidenceRead } from "./github-check-budget";
import { SOURCE_MIRROR } from "@/lib/register/repo-records";
import {
  bracketIds,
  itemIdsOf,
  type PrdPullRequest,
  type PrdTestResult,
  type PrdWalk,
} from "./status";

type Fetcher = typeof fetch;

const API = `${SOURCE_MIRROR}/api/v1/repos`;
/** One slow mirror must not hold a page: each read gives up after this long. */
const READ_TIMEOUT_MS = 8_000;
/** How far back on the batch branch to look for merges, in commits. */
const COMMIT_PAGES = 8;
// The production mirror caps commit pages at 50 even when asked for 100.
const COMMIT_PAGE_SIZE = 50;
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
 * Merges into a branch that carry an item ID, newest first. A squash
 * merge's first line is the pull request's title with its number appended:
 * `[R1] One status module (#1812)`.
 */
export type BranchCommit = {
  sha: string;
  /** The first line of its message. */
  title: string;
  date: string | null;
  url: string | null;
};

/** A branch's commits, newest first. Null when the mirror did not answer. */
export async function readBranchCommits(
  repoPath: string,
  branch: string,
  fetcher: Fetcher = fetch,
  pages: number = COMMIT_PAGES,
): Promise<BranchCommit[] | null> {
  const out: BranchCommit[] = [];
  for (let page = 1; page <= pages; page++) {
    const commits = await getJson<MirrorCommit[]>(
      `${API}/${repoPath}/commits?sha=${encodeURIComponent(branch)}&limit=${COMMIT_PAGE_SIZE}&page=${page}&stat=false&verification=false&files=false`,
      fetcher,
    );
    if (!Array.isArray(commits)) return page === 1 ? null : out;
    if (commits.length === 0) break;
    for (const c of commits) {
      out.push({
        sha: c.sha,
        title: (c.commit?.message ?? "").split("\n")[0],
        date: c.commit?.committer?.date ?? c.created ?? null,
        url: c.html_url ?? null,
      });
    }
    if (commits.length < COMMIT_PAGE_SIZE) break;
  }
  return out;
}

/** The commits of a branch that carry an item ID, as merges into it. */
export function mergedFrom(commits: readonly BranchCommit[], base: string): PrdPullRequest[] {
  const merged: PrdPullRequest[] = [];
  for (const c of commits) {
    if (itemIdsOf({ title: c.title, branch: "" }).length === 0) continue;
    const number = /\(#(\d+)\)\s*$/.exec(c.title);
    merged.push({
      number: number ? Number(number[1]) : null,
      title: c.title,
      branch: "",
      base,
      state: "merged",
      draft: false,
      mergeCommit: c.sha,
      mergedAt: c.date,
      url: c.url,
    });
  }
  return merged;
}

/** The branch production is built from. Null when the mirror did not answer. */
export async function readDefaultBranch(
  repoPath: string,
  fetcher: Fetcher = fetch,
): Promise<string | null> {
  const repo = await getJson<{ default_branch?: string }>(`${API}/${repoPath}`, fetcher);
  return repo?.default_branch ?? null;
}

/**
 * Is a commit in the production build? Both are looked up among the default
 * branch's commits, newest first: a commit at or below the build's place is
 * in it. Null when it cannot be said: the build's commit is not known, or
 * neither is among the commits that were read.
 */
export function liveCheck(
  defaultCommits: readonly BranchCommit[] | null,
  build: string | null,
): (commit: string) => boolean | null {
  if (!defaultCommits || !build) return () => null;
  const at = (sha: string) =>
    defaultCommits.findIndex((c) => c.sha.startsWith(sha) || sha.startsWith(c.sha));
  const built = at(build);
  if (built < 0) return () => null;
  return (commit) => {
    const i = at(commit);
    // Not among the commits read: older than what was read, or not on this
    // branch at all. Only the second is certain when the list reached its end.
    if (i < 0) return defaultCommits.length % COMMIT_PAGE_SIZE === 0 ? null : false;
    return i >= built;
  };
}

/** How many recently updated branches have their commits read for the items they carry. */
const CARRYING_BRANCHES_MAX = 6;
/** A branch untouched for longer than this is not a build in flight. */
const CARRYING_RECENT_MS = 14 * 24 * 3_600_000;

/**
 * Work that is pushed and not merged: branches whose name carries an item
 * ID, and the most recently updated other branches, whose commits are read:
 * every item named by a commit (`[R7] …`) that is not yet on the batch or the
 * default branch is carried by that branch. This is what makes a build on a
 * draft visible before anything merges. A branch that carries no item is not
 * listed.
 */
export async function readOpenBranches(
  repoPath: string,
  batchBranch: string,
  fetcher: Fetcher = fetch,
  options: { skip?: readonly string[]; mergedShas?: ReadonlySet<string>; now?: number } = {},
): Promise<PrdPullRequest[]> {
  const skip = new Set([batchBranch, ...(options.skip ?? [])]);
  const now = options.now ?? Date.now();
  const named: string[] = [];
  const others: Array<{ name: string; at: number }> = [];
  for (let page = 1; page <= 5; page++) {
    const branches = await getJson<
      Array<{ name: string; commit?: { message?: string; timestamp?: string } }>
    >(`${API}/${repoPath}/branches?limit=${PAGE_SIZE}&page=${page}`, fetcher);
    if (!Array.isArray(branches) || branches.length === 0) break;
    for (const b of branches) {
      if (skip.has(b.name)) continue;
      if (itemIdsOf({ title: "", branch: b.name }).length > 0) {
        named.push(b.name);
        continue;
      }
      const at = Date.parse(b.commit?.timestamp ?? "");
      // No time given: judged by its newest commit's subject alone.
      const tipNames = bracketIds((b.commit?.message ?? "").split("\n")[0]).length > 0;
      if (Number.isFinite(at) ? now - at <= CARRYING_RECENT_MS : tipNames)
        others.push({ name: b.name, at: Number.isFinite(at) ? at : 0 });
    }
    if (branches.length < PAGE_SIZE) break;
  }
  const recent = others.sort((a, b) => b.at - a.at).slice(0, CARRYING_BRANCHES_MAX);
  const carried = await Promise.all(
    recent.map(async ({ name }) => {
      const commits = await readBranchCommits(repoPath, name, fetcher, 2);
      const ids = new Set<string>();
      for (const c of commits ?? []) {
        if (options.mergedShas?.has(c.sha)) continue;
        for (const id of bracketIds(c.title)) ids.add(id);
      }
      return { name, ids: [...ids] };
    }),
  );
  const entry = (name: string, carries?: string[]): PrdPullRequest => ({
    number: null,
    title: "",
    branch: name,
    base: batchBranch,
    state: "open",
    draft: true,
    mergeCommit: null,
    mergedAt: null,
    url: `${SOURCE_MIRROR}/${repoPath}/src/branch/${enc(name)}`,
    ...(carries ? { carries } : {}),
  });
  return [
    ...named.map((name) => entry(name)),
    ...carried.filter((c) => c.ids.length > 0).map((c) => entry(c.name, c.ids)),
  ];
}

/**
 * The status lists a build keeps (`docs/walks/<set>/README.md`) on a branch:
 * the build's own account of what is done. A claim, shown as one.
 */
export async function readStatusLists(
  repoPath: string,
  ref: string,
  fetcher: Fetcher = fetch,
): Promise<Array<{ set: string; text: string; suggestions: string | null }>> {
  const sets = await getJson<ContentEntry[]>(
    `${API}/${repoPath}/contents/docs/walks?ref=${encodeURIComponent(ref)}`,
    fetcher,
  );
  if (!Array.isArray(sets)) return [];
  const lists: Array<{ set: string; text: string; suggestions: string | null }> = [];
  for (const dir of sets.filter((e) => e.type === "dir").slice(0, 4)) {
    const text = await getText(
      `${API}/${repoPath}/raw/${enc(`docs/walks/${dir.name}/README.md`)}?ref=${encodeURIComponent(ref)}`,
      fetcher,
    );
    if (!text) continue;
    // What the build suggests the PRD should say, kept beside its list.
    const suggestions = await getText(
      `${API}/${repoPath}/raw/${enc(`docs/walks/${dir.name}/${PRD_SUGGESTIONS_FILE}`)}?ref=${encodeURIComponent(ref)}`,
      fetcher,
    );
    lists.push({ set: dir.name, text, suggestions: suggestions || null });
  }
  return lists;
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

async function githubCheck(
  commit: string,
  fetcher: Fetcher,
): Promise<{ commit: string; passed: true } | null> {
  // This Actions job exists only on main, after the full suite passes or
  // GitHub verifies that the tested PR merge has the identical Git tree.
  const checks = await getJson<{
    check_runs?: Array<{
      name?: string;
      head_sha?: string;
      conclusion?: string;
      app?: { id?: number; slug?: string };
    }>;
  }>(
    `${GITHUB_API_BASE}/repos/bitbaum/loki/commits/${commit}/check-runs?check_name=PRD%20test%20evidence`,
    fetcher,
  );
  const receipt = (Array.isArray(checks?.check_runs) ? checks.check_runs : []).find(
    (run) =>
      run.name === "PRD test evidence" &&
      run.head_sha === commit &&
      run.app?.id === 15368 &&
      run.app.slug === "github-actions",
  );
  return receipt?.conclusion === "success" ? { commit, passed: true } : null;
}

const budgetedGithubCheck = createGithubCheckReader(
  (commit) => githubCheck(commit, fetch),
  permitGithubEvidenceRead,
);

/**
 * Did the checks on this commit pass? The forge's combined status: "success"
 * is a pass, "failure" or "error" a fail, and no status at all is no result.
 */
export async function readChecks(
  repoPath: string,
  commit: string,
  fetcher: Fetcher = fetch,
): Promise<PrdTestResult | null> {
  if (repoPath.toLowerCase() === "bitbaum/loki" && /^[0-9a-f]{40}$/.test(commit)) {
    return fetcher === fetch ? budgetedGithubCheck(commit) : githubCheck(commit, fetcher);
  }

  const status = await getJson<{ state?: string; total_count?: number }>(
    `${API}/${repoPath}/commits/${commit}/status`,
    fetcher,
  );
  if (!status || !status.total_count) return null;
  if (status.state === "success") return { commit, passed: true };
  if (status.state === "failure" || status.state === "error") return { commit, passed: false };
  return null;
}
