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
import { isPrdItemId } from "./parse";
import { checksState } from "@/lib/prompts/commit-checks";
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
/** How far back to look on a branch in flight, in pages (the whole history: history.ts). */
const COMMIT_PAGES = 8;
// The production mirror caps commit pages at 50 even when asked for 100.
export const COMMIT_PAGE_SIZE = 50;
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

/**
 * The branch a batch is built on: the repository's default branch (`main`).
 * The old `next` branch is retired (R91). It is read only when the default
 * branch cannot be read, so a lagging `next` never hides work on main.
 */
export async function readBatchBranch(
  repoPath: string,
  fetcher: Fetcher = fetch,
): Promise<string | null> {
  const repo = await getJson<{ default_branch?: string }>(`${API}/${repoPath}`, fetcher);
  if (repo?.default_branch) return repo.default_branch;
  const next = await getJson<{ name: string }>(`${API}/${repoPath}/branches/next`, fetcher);
  return next?.name ?? null;
}

export type PrdFileRef = {
  slug: string;
  file: string;
  path: string;
  /** Every file in its folder. */
  beside: string[];
};

/** The files of a folder; empty when it is not there or did not answer. */
export async function listFolder(
  repoPath: string,
  ref: string,
  path: string,
  fetcher: Fetcher = fetch,
): Promise<string[]> {
  const files = await getJson<ContentEntry[]>(
    `${API}/${repoPath}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`,
    fetcher,
  );
  return Array.isArray(files) ? files.filter((e) => e.type === "file").map((e) => e.name) : [];
}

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
    const beside = await listFolder(repoPath, ref, `docs/prd/${folder.name}`, fetcher);
    const file = pickPrdFile(beside);
    if (file)
      found.push({ slug: folder.name, file, path: `docs/prd/${folder.name}/${file}`, beside });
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
  parents?: Array<{ sha?: string }>;
  commit?: { message?: string; committer?: { date?: string } };
};

/**
 * One commit of a branch. A squash merge's first line is the pull request's
 * title with its number appended: `[R1] One status module (#1812)`.
 */
export type BranchCommit = {
  sha: string;
  /** The first line of its message. */
  title: string;
  /** Items its message names on `PRD:` lines (`PRD: R47 R54`). */
  items?: string[];
  /** Its message says it belongs to no item (`PRD: none, <why>`). */
  outside?: true;
  date: string | null;
  url: string | null;
  parents?: string[];
};

/**
 * The items a commit message names on its `PRD:` lines. A squash merge keeps
 * the line of every commit it holds. Only whole item IDs count: `R134-13.2` is
 * a finding under R134, not R134 itself. A line may name its plan first
 * (`PRD: corner-shop R1`), kept as "corner-shop R1": two plans of one
 * repository can both have an R1 (R48).
 */
export function trailerItems(message: string): string[] {
  const ids = new Set<string>();
  for (const line of message.matchAll(/^[ \t]*(?:[*-][ \t]+)?PRD:[ \t]*(.+)$/gm)) {
    const words = line[1]!.split(/[\s,;]+/).filter(Boolean);
    const plan =
      words.length > 1 && !isPrdItemId(words[0]!) && /^[A-Za-z][\w.-]*$/.test(words[0]!)
        ? `${words[0]} `
        : "";
    for (const word of words) if (isPrdItemId(word)) ids.add(`${plan}${word}`);
  }
  return [...ids];
}

/** Which plan is read, and the repository's other plans. */
export type PlanScope = { slug: string; others: readonly string[] };

/**
 * The items of this plan a commit names, or null when it names another plan
 * only: then nothing in it, its title included, is about this one.
 */
export function itemsForPlan(items: readonly string[] | undefined, scope?: PlanScope) {
  const mine: string[] = [];
  let elsewhere = false;
  for (const named of items ?? []) {
    const [plan, id] = named.includes(" ") ? named.split(" ") : [null, named];
    if (plan && plan !== scope?.slug && scope?.others.includes(plan)) elsewhere = true;
    else mine.push(id!);
  }
  return elsewhere && mine.length === 0 ? null : mine;
}

/** One page of a branch's commits, newest first. Null when the mirror did not answer. */
export async function readCommitPage(
  repoPath: string,
  branch: string,
  page: number,
  fetcher: Fetcher = fetch,
): Promise<BranchCommit[] | null> {
  const commits = await getJson<MirrorCommit[]>(
    `${API}/${repoPath}/commits?sha=${encodeURIComponent(branch)}&limit=${COMMIT_PAGE_SIZE}&page=${page}&stat=false&verification=false&files=false`,
    fetcher,
  );
  if (!Array.isArray(commits)) return null;
  return commits.map((c) => {
    const message = c.commit?.message ?? "";
    return {
      sha: c.sha,
      title: message.split("\n")[0]!,
      items: trailerItems(message),
      ...(/^[ \t]*(?:[*-][ \t]+)?PRD:[ \t]*none\b/im.test(message)
        ? { outside: true as const }
        : {}),
      date: c.commit?.committer?.date ?? c.created ?? null,
      url: c.html_url ?? null,
      parents: (c.parents ?? []).flatMap((p) => (p.sha ? [p.sha] : [])),
    };
  });
}

/** A branch's newest commits, a few pages of them. Null when the mirror did not answer. */
export async function readBranchCommits(
  repoPath: string,
  branch: string,
  fetcher: Fetcher = fetch,
  pages: number = COMMIT_PAGES,
): Promise<BranchCommit[] | null> {
  const out: BranchCommit[] = [];
  for (let page = 1; page <= pages; page++) {
    const commits = await readCommitPage(repoPath, branch, page, fetcher);
    if (!commits) return page === 1 ? null : out;
    out.push(...commits);
    if (commits.length < COMMIT_PAGE_SIZE) break;
  }
  return out;
}

/**
 * The merge that put each commit on the branch, for commits that came in with
 * a merge of several (not squashed). A commit made on the branch itself has no
 * entry: it is its own landing.
 */
export function landings(commits: readonly BranchCommit[]): Map<string, BranchCommit> {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const line: BranchCommit[] = [];
  const onLine = new Set<string>();
  let at: BranchCommit | undefined = commits[0];
  while (at && !onLine.has(at.sha)) {
    line.push(at);
    onLine.add(at.sha);
    at = bySha.get(at.parents?.[0] ?? "");
  }
  const landed = new Map<string, BranchCommit>();
  // Oldest merge first: a commit belongs to the first merge that brought it in.
  for (const merge of line.reverse()) {
    const next = (merge.parents ?? []).slice(1);
    while (next.length > 0) {
      const sha = next.pop()!;
      const commit = bySha.get(sha);
      if (!commit || onLine.has(sha) || landed.has(sha)) continue;
      landed.set(sha, merge);
      next.push(...(commit.parents ?? []));
    }
  }
  return landed;
}

/** The pull request a merge's title names at its end: `… (#1812)`. */
export function pullNumberOf(title: string): number | null {
  const number = /\(#(\d+)\)\s*$/.exec(title);
  return number ? Number(number[1]) : null;
}

/**
 * The commits of a branch that carry an item ID, as merges into it, newest
 * first, and the ones whose pull request the PRD links as an item's evidence.
 * The merge commit is the one that put the work on this branch: that is where
 * its tests ran, and what the production build is compared with.
 */
export function mergedFrom(
  commits: readonly BranchCommit[],
  base: string,
  linked: ReadonlySet<number> = new Set(),
  scope?: PlanScope,
): PrdPullRequest[] {
  const merged: PrdPullRequest[] = [];
  const landed = landings(commits);
  for (const c of commits) {
    const number = pullNumberOf(c.title);
    const isLinked = number !== null && linked.has(number);
    const mine = itemsForPlan(c.items, scope);
    if (!isLinked && mine === null) continue;
    const items = mine ?? [];
    if (!isLinked && itemIdsOf({ title: c.title, branch: "", carries: items }).length === 0)
      continue;
    const merge = landed.get(c.sha) ?? c;
    merged.push({
      number: number ?? pullNumberOf(merge.title),
      title: c.title,
      branch: "",
      base,
      state: "merged",
      draft: false,
      mergeCommit: merge.sha,
      mergedAt: merge.date,
      url: merge.url,
      ...(items.length > 0 ? { carries: items } : {}),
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
  /** Whether the list goes back to the branch's first commit. */
  complete: boolean = (defaultCommits?.length ?? 0) % COMMIT_PAGE_SIZE !== 0,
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
    if (i < 0) return complete ? false : null;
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
  options: {
    skip?: readonly string[];
    mergedShas?: ReadonlySet<string>;
    scope?: PlanScope;
    now?: number;
  } = {},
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
        const mine = itemsForPlan(c.items, options.scope);
        if (mine) for (const id of [...bracketIds(c.title), ...mine]) ids.add(id);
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
  wanted: (set: string) => boolean = () => true,
): Promise<Array<{ set: string; text: string; suggestions: string | null }>> {
  const sets = await getJson<ContentEntry[]>(
    `${API}/${repoPath}/contents/docs/walks?ref=${encodeURIComponent(ref)}`,
    fetcher,
  );
  if (!Array.isArray(sets)) return [];
  const lists: Array<{ set: string; text: string; suggestions: string | null }> = [];
  for (const dir of sets.filter((e) => e.type === "dir" && wanted(e.name)).slice(0, 4)) {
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

export type WalkSets = Record<string, Record<string, PrdWalk>>;

/**
 * The evidence folders of one plan: never one named after another plan, and
 * otherwise those that hold an item of this plan (R48).
 */
export function setsOfPlan(walks: WalkSets, ids: ReadonlySet<string>, scope: PlanScope): string[] {
  return Object.keys(walks).filter(
    (set) =>
      set === scope.slug ||
      (!scope.others.includes(set) && Object.keys(walks[set]!).some((id) => ids.has(id))),
  );
}

/** The newest commits that changed a file; none when they cannot be read. */
export async function readPathCommits(
  repoPath: string,
  ref: string,
  path: string,
  fetcher: Fetcher = fetch,
): Promise<string[]> {
  const commits = await getJson<MirrorCommit[]>(
    `${API}/${repoPath}/commits?sha=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&limit=50&stat=false&verification=false&files=false`,
    fetcher,
  );
  return Array.isArray(commits) ? commits.map((c) => c.sha) : [];
}

/** When the newest commit touched a path, ISO; null when it cannot be read. */
export async function readPathChangedAt(
  repoPath: string,
  ref: string,
  path: string,
  fetcher: Fetcher = fetch,
): Promise<string | null> {
  const newest = await getJson<MirrorCommit[]>(
    `${API}/${repoPath}/commits?sha=${encodeURIComponent(ref)}&path=${encodeURIComponent(path)}&limit=1&stat=false&verification=false&files=false`,
    fetcher,
  );
  const at = Array.isArray(newest) ? newest[0] : undefined;
  return at?.commit?.committer?.date ?? at?.created ?? null;
}

/**
 * Walk folders by set, then item ID: `docs/walks/<set>/<ID>/…`. One listing of `docs`
 * finds the walks folder; one recursive read of that folder gives every file.
 * Returns null when the mirror could not be read (which is not "no walks").
 */
export async function readWalks(
  repoPath: string,
  ref: string,
  fetcher: Fetcher = fetch,
): Promise<WalkSets | null> {
  const docs = await getJson<ContentEntry[]>(
    `${API}/${repoPath}/contents/docs?ref=${encodeURIComponent(ref)}`,
    fetcher,
  );
  if (!Array.isArray(docs)) return null;
  const walksDir = docs.find((e) => e.type === "dir" && e.name === "walks");
  if (!walksDir) return {};
  const walks: WalkSets = {};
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
      const [set, id, ...rest] = entry.path.split("/");
      if (!set || !id || rest.length === 0) continue;
      ((walks[set] ??= {})[id] ??= { files: [] }).files.push(rest.join("/"));
    }
    if (!tree.truncated) break;
  }
  return walks;
}

/**
 * Did the tests on this commit pass, by the statuses the mirror holds? The
 * fallback for a commit GitHub was not asked about. Judged like GitHub's own:
 * a green deploy alone is no result.
 */
export async function readChecks(
  repoPath: string,
  commit: string,
  fetcher: Fetcher = fetch,
): Promise<PrdTestResult | null> {
  const status = await getJson<{
    state?: string;
    total_count?: number;
    statuses?: Array<{ context?: string; status?: string }> | null;
  }>(`${API}/${repoPath}/commits/${commit}/status`, fetcher);
  if (!status || !status.total_count) return null;
  if (status.statuses?.length) {
    const said = checksState(
      status.statuses.map((s) => ({ context: s.context ?? "", state: s.status?.toUpperCase() })),
    );
    return said === "passed" || said === "failed" ? { commit, passed: said === "passed" } : null;
  }
  if (status.state === "success") return { commit, passed: true };
  if (status.state === "failure" || status.state === "error") return { commit, passed: false };
  return null;
}
