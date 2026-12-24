/**
 * Loads a project's PRD page: the file, then the evidence, then the statuses.
 *
 * Where the file comes from, in this order:
 *   1. a private folder on the server, `<LOKI_PRD_PRIVATE_ROOT>/<repository
 *      name>/<slug>/`, for a PRD that must not sit in a public repository
 *      (the redesign PRD names people and business figures, D44);
 *   2. the project's repository, `docs/prd/<slug>/`, read from the source
 *      mirror on the batch branch.
 *
 * The evidence always comes from the repository. What could not be read is
 * listed on the page; it is never taken as "nothing there".
 */
import { parsePrdSuggestions } from "./suggestions";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { githubRepoPath } from "@/lib/register/repo-records";
import { buildCommit } from "@/lib/build-ref";
import type { CommitTests } from "@/lib/prompts/commit-checks";
import { SOURCE_MIRROR } from "@/lib/register/repo-records";
import {
  listPrds,
  type PrdFileRef,
  liveCheck,
  mergedFrom,
  pickPrdFile,
  pullNumberOf,
  readBatchBranch,
  readChecks,
  readDefaultBranch,
  readOpenBranches,
  readPrdFile,
  readStatusLists,
  readWalks,
} from "./mirror";
import type { BuildReader } from "./build-evidence";
import { clearHistory, readHistory, type BranchHistory } from "./history";
import { layItemChanges, type KeptChange } from "./item-layer";
import { buildPrdPage, type PrdPageData, type PrdStatusList } from "./page-data";
import { splitSections, type PrdSection } from "./sections";
import { PRD_CHANGES_FILE, parsePrdChanges } from "./changes";
import { nowEntries } from "./now-block";
import type { PrdPlanSummary } from "./at-a-glance";
import { parsePrd, type ParsedPrd, type PrdItem } from "./parse";
import { readSessions, type SessionStateRow } from "./sessions";
import { mergeOf, type PrdEvidence, type PrdSession, type PrdTestResult } from "./status";

export const PRD_PRIVATE_ROOT_ENV = "LOKI_PRD_PRIVATE_ROOT";

export type PrdLoadResult =
  | { state: "ready"; data: PrdPageData }
  /** The project has no repository Loki can read. */
  | { state: "no-repository" }
  /** The repository has no PRD yet. */
  | { state: "no-prd"; batchBranch: string | null }
  /** The mirror did not answer. */
  | { state: "unreadable" }
  /**
   * A private PRD folder is set for this server and it could not be read.
   * Said as that, with where it looked: it is not "this project has no PRD".
   */
  | { state: "file-unreadable"; looked: string };

type PrdText = {
  slug: string;
  file: string;
  text: string;
  /** The change list kept beside the PRD (R5.8), when there is one. */
  changes?: string | null;
};

/** PRDs kept in the private folder for this repository. */
export function readPrivatePrds(root: string | undefined, repoName: string): PrdText[] {
  if (!root || !/^[\w.-]+$/.test(repoName)) return [];
  const base = join(root, repoName);
  if (!existsSync(base)) return [];
  const found: PrdText[] = [];
  for (const slug of readdirSync(base)) {
    const dir = join(base, slug);
    try {
      if (!statSync(dir).isDirectory()) continue;
      const file = pickPrdFile(readdirSync(dir));
      if (file)
        found.push({
          slug,
          file: `${slug}/${file} (private)`,
          text: readFileSync(join(dir, file), "utf8"),
          changes: existsSync(join(dir, PRD_CHANGES_FILE))
            ? readFileSync(join(dir, PRD_CHANGES_FILE), "utf8")
            : null,
        });
    } catch {
      // A folder that cannot be read is skipped; the repository is still tried.
    }
  }
  return found;
}

/** The plans available in the same sources used by the project PRD reader. */
export async function listProjectPrds(
  gitUrl: string | null | undefined,
  fetcher: typeof fetch = fetch,
  privateRoot = process.env[PRD_PRIVATE_ROOT_ENV],
): Promise<string[]> {
  const repoPath = githubRepoPath(gitUrl);
  if (!repoPath) return [];
  const privateSlugs = readPrivatePrds(privateRoot, repoPath.split("/")[1]).map((prd) => prd.slug);
  const [batch, published] = await Promise.all([
    readBatchBranch(repoPath, fetcher),
    readDefaultBranch(repoPath, fetcher),
  ]);
  const branches = [...new Set([batch, published].filter((ref): ref is string => !!ref))];
  const publicLists = await Promise.all(branches.map((ref) => listPrds(repoPath, ref, fetcher)));
  return [...new Set([...privateSlugs, ...publicLists.flat().map((prd) => prd.slug)])].sort();
}

/** Plans whose progress is read for the picker; past this only names are shown. */
const PLANS_READ = 8;

/**
 * Each plan with its version and progress (R48). One after another: every
 * plan reads the same branches from the mirror, and the page itself is waiting
 * for that mirror too. A plan that cannot be read is left out, and the picker
 * keeps its name.
 */
export async function loadPrdPlans(
  input: Omit<PrdFileInput, "slug"> & { now?: Date; build?: BuildReader },
): Promise<PrdPlanSummary[]> {
  const slugs = await listProjectPrds(input.gitUrl, input.fetcher, input.privateRoot);
  if (slugs.length < 2) return [];
  const plans: PrdPlanSummary[] = [];
  for (const slug of slugs.slice(0, PLANS_READ)) {
    const page = await loadPrdPage({ ...input, slug }).catch(() => null);
    if (page?.state !== "ready") continue;
    const { title, version, verified, counts } = page.data;
    plans.push({
      slug,
      title,
      version,
      verified,
      total: counts.total,
      inProgress: counts["in-progress"],
      held: counts.held,
    });
  }
  return plans;
}

const CACHE_TTL_MS = 60_000;
/** The mirror's part of a page: the file and the merged-work evidence. */
type Mirrored =
  | {
      state: "ready";
      chosen: PrdText;
      prd: ParsedPrd;
      evidence: PrdEvidence;
      unread: string[];
      statusLists: PrdStatusList[];
      sections: PrdSection[];
      repoPath: string;
      /** The branch production is built from, as far as it is read. */
      history: BranchHistory | null;
      /** What the mirror says of a commit's tests, asked once per read. */
      mirrorTests: Map<string, Promise<PrdTestResult | null>>;
    }
  | { state: "no-prd"; batchBranch: string | null }
  | { state: "file-unreadable"; looked: string };
const cache = new Map<string, { at: number; result: Mirrored }>();

export function clearPrdCache(): void {
  cache.clear();
  clearHistory();
}

export async function loadPrdPage(input: {
  gitUrl: string | null | undefined;
  /** Which PRD, when the project has several. Default: the first by name. */
  slug?: string;
  /** Sessions started for an item, from the run records. */
  sessions?: PrdSession[];
  /** The project's session rows; their handoffs are read against this PRD. */
  sessionRows?: SessionStateRow[];
  /** Is this commit in the production build? Null when not known. */
  isLive?: (commit: string) => boolean | null;
  /** Asks GitHub for the tests and the site for its version (build-evidence). */
  build?: BuildReader;
  fetcher?: typeof fetch;
  privateRoot?: string;
  /** The reader's own kept changes to this PRD's items (item-layer). */
  keptFor?: (slug: string) => Promise<KeptChange[]>;
  now?: Date;
}): Promise<PrdLoadResult> {
  const repoPath = githubRepoPath(input.gitUrl);
  if (!repoPath) return { state: "no-repository" };
  const fetcher = input.fetcher ?? fetch;
  const now = input.now ?? new Date();
  const cacheKey = `${repoPath}#${input.slug ?? ""}`;
  // Sessions change by the second and are passed in; only the mirror's part
  // is cached, and every answer is built with the caller's sessions.
  const hit = cache.get(cacheKey);
  let mirrored: Mirrored | null = hit && now.getTime() - hit.at < CACHE_TTL_MS ? hit.result : null;
  if (!mirrored) {
    mirrored = await readMirrored(repoPath, input.slug, fetcher, input.privateRoot);
    if (!mirrored) return { state: "unreadable" };
    cache.set(cacheKey, { at: now.getTime(), result: mirrored });
  }
  if (mirrored.state === "no-prd" || mirrored.state === "file-unreadable") return mirrored;

  const { chosen, unread } = mirrored;
  // A failed read of the changes shows the file as it is.
  const kept = (await input.keptFor?.(chosen.slug).catch(() => [])) ?? [];
  // Laid before the statuses are read, so an added item gets its own.
  const prd = { ...mirrored.prd, items: layItemChanges(mirrored.prd.items, kept) };
  const known = prd.items.flatMap((i) => [i.id, ...i.alsoKnownAs]);
  const read = readSessions(input.sessionRows ?? [], known);
  const [proof, isLive] = await Promise.all([
    readProof(mirrored, prd.items, input.build, fetcher),
    input.isLive ?? readIsLive(mirrored.history, input.build),
  ]);
  const evidence: PrdEvidence = {
    ...mirrored.evidence,
    ...proof,
    sessions: [...(input.sessions ?? []), ...read.sessions],
    isLive,
  };
  return {
    state: "ready",
    data: buildPrdPage({
      slug: chosen.slug,
      file: chosen.file,
      prd,
      evidence,
      unread,
      reports: read.reports,
      statusLists: mirrored.statusLists,
      changes: parsePrdChanges(chosen.changes ?? ""),
      nowList: nowEntries(chosen.text),
      own: kept,
      sections: mirrored.sections.map(({ index, title, level }) => ({ index, title, level })),
      now,
    }),
  };
}

type Ready = Extract<Mirrored, { state: "ready" }>;

/**
 * The tests on the merge each item's proof is read on. GitHub is asked first;
 * the mirror's own statuses are the fallback. A commit neither knows about gets
 * the reason, never a result.
 */
async function readProof(
  mirrored: Ready,
  items: readonly PrdItem[],
  build: BuildReader | undefined,
  fetcher: typeof fetch,
): Promise<Pick<PrdEvidence, "tests" | "testGaps">> {
  const merges = new Map<string, { pull: number | null; items: string[] }>();
  for (const item of items) {
    const merge = mergeOf(item, mirrored.evidence);
    if (!merge?.mergeCommit) continue;
    const had = merges.get(merge.mergeCommit);
    if (had) had.items.push(item.id);
    else merges.set(merge.mergeCommit, { pull: merge.number, items: [item.id] });
  }
  const asked = build
    ? await build
        .tests([...merges].map(([sha, { pull }]) => ({ sha, pull })))
        .catch((): Map<string, CommitTests> => new Map())
    : undefined;
  const tests: Record<string, PrdTestResult[]> = {};
  const testGaps: NonNullable<PrdEvidence["testGaps"]> = {};
  await Promise.all(
    [...merges].map(async ([commit, { items: ids }]) => {
      const said = asked?.get(commit);
      let result: PrdTestResult | null = null;
      if (said?.state === "passed" || said?.state === "failed") {
        result = { commit, passed: said.state === "passed", on: said.on };
      } else if (!said) {
        let once = mirrored.mirrorTests.get(commit);
        if (!once) {
          once = readChecks(mirrored.repoPath, commit, fetcher);
          mirrored.mirrorTests.set(commit, once);
        }
        result = await once;
      }
      if (result) for (const id of ids) (tests[id] ??= []).push(result);
      else if (said) testGaps[commit] = said.state === "running" ? "running" : "not-run";
      else if (build) testGaps[commit] = asked === null ? "not-connected" : "not-read";
    }),
  );
  return { tests, testGaps };
}

/** Compared with the commit this server runs, or the one the project's site names. */
async function readIsLive(history: BranchHistory | null, build: BuildReader | undefined) {
  if (!history) return () => null;
  const has = (sha: string) =>
    history.commits.some((c) => c.sha.startsWith(sha) || sha.startsWith(c.sha));
  const own = buildCommit();
  const running = own && has(own) ? own : ((await build?.live().catch(() => null)) ?? null);
  return liveCheck(history.commits, running, history.complete);
}

/**
 * One section of a project's PRD, as written, for "Read the full PRD". Null
 * when there is no such section or the file cannot be read. The same file
 * the page was built from: the cache is shared.
 */
export async function loadPrdSection(
  input: PrdFileInput & { index: number },
): Promise<PrdSection | null> {
  const ready = await readReadyPrd(input);
  return ready?.sections.find((section) => section.index === input.index) ?? null;
}

/** The whole file as written, from the same cache: what an item is based on is read in it. */
export async function loadPrdText(input: PrdFileInput): Promise<string | null> {
  return (await readReadyPrd(input))?.chosen.text ?? null;
}

type PrdFileInput = {
  gitUrl: string | null | undefined;
  slug?: string;
  fetcher?: typeof fetch;
  privateRoot?: string;
};

async function readReadyPrd(
  input: PrdFileInput,
): Promise<Extract<Mirrored, { state: "ready" }> | null> {
  const repoPath = githubRepoPath(input.gitUrl);
  if (!repoPath) return null;
  const cacheKey = `${repoPath}#${input.slug ?? ""}`;
  const hit = cache.get(cacheKey);
  const mirrored =
    hit && Date.now() - hit.at < CACHE_TTL_MS
      ? hit.result
      : await readMirrored(repoPath, input.slug, input.fetcher ?? fetch, input.privateRoot);
  return mirrored?.state === "ready" ? mirrored : null;
}

/**
 * Why a private PRD folder cannot be used, or null when it can or none is
 * set. Only the folder set for this server is judged: a repository with no
 * folder of its own under it simply has no private PRD.
 */
export function privateFolderProblem(root: string | undefined, repoName: string): string | null {
  if (!root) return null;
  try {
    if (!statSync(root).isDirectory()) return `the private PRD folder (${root}) is not a folder`;
  } catch {
    return `the private PRD folder (${root}) is gone or cannot be opened`;
  }
  const base = join(root, repoName);
  if (!existsSync(base)) return null;
  try {
    const slugs = readdirSync(base).filter((slug) => {
      try {
        return statSync(join(base, slug)).isDirectory();
      } catch {
        return false;
      }
    });
    for (const slug of slugs) {
      const file = pickPrdFile(readdirSync(join(base, slug)));
      if (!file) continue;
      // Reading it is the test: a file that is there and cannot be read.
      readFileSync(join(base, slug, file), "utf8");
      return null;
    }
    return slugs.length > 0 ? `${base}: its folders hold no PRD file that could be found` : null;
  } catch {
    return `${base} cannot be read`;
  }
}

/** Null when the mirror did not answer. */
async function readMirrored(
  repoPath: string,
  slug: string | undefined,
  fetcher: typeof fetch,
  privateRoot: string | undefined,
): Promise<Mirrored | null> {
  const batchBranch = await readBatchBranch(repoPath, fetcher);
  const repoName = repoPath.split("/")[1];
  const root = privateRoot ?? process.env[PRD_PRIVATE_ROOT_ENV];
  const problem = privateFolderProblem(root, repoName);
  if (problem) return { state: "file-unreadable", looked: problem };
  const privatePrds = readPrivatePrds(root, repoName);

  let chosen: PrdText | null =
    (slug ? privatePrds.find((p) => p.slug === slug) : privatePrds[0]) ?? null;
  if (!chosen) {
    if (!batchBranch) return null;
    // The batch branch first, then the branch production is built from: a
    // `next` that lags behind main has no PRD yet, and "no PRD" would then be
    // said about a repository that has one. Walked as a new account on
    // 16 Dec 2026: Loki's own PRD was on main only, the Plan page drew it and
    // this page said there was none. Same order as src/lib/walkthrough/load.ts.
    const fallback = await readDefaultBranch(repoPath, fetcher);
    const refs = [...new Set([batchBranch, fallback].filter((r): r is string => !!r))];
    let found: { ref: PrdFileRef; branch: string } | null = null;
    for (const branch of refs) {
      const listed = (await listPrds(repoPath, branch, fetcher)).sort((x, y) =>
        x.slug.localeCompare(y.slug),
      );
      const hit = slug ? listed.find((p) => p.slug === slug) : listed[0];
      if (hit) {
        found = { ref: hit, branch };
        break;
      }
    }
    if (!found) return { state: "no-prd", batchBranch };
    const { ref, branch } = found;
    const text = await readPrdFile(repoPath, branch, ref.path, fetcher);
    if (text === null) return null;
    // The change list beside it, when the repository keeps one.
    const changes = await readPrdFile(
      repoPath,
      branch,
      ref.path.replace(/[^/]+$/, PRD_CHANGES_FILE),
      fetcher,
    );
    chosen = { slug: ref.slug, file: ref.path, text, changes };
  }

  const prd = parsePrd(chosen.text);
  const unread: string[] = [];
  const evidence: PrdEvidence = {
    pullRequests: [],
    sessions: [],
    walks: {},
    tests: {},
    isLive: () => null,
    batchBranch: batchBranch ?? "main",
    defaultBranch: null,
  };
  let statusLists: PrdStatusList[] = [];
  let history: BranchHistory | null = null;

  if (!batchBranch) {
    unread.push("The repository's branches could not be read, so no build evidence is shown.");
  } else {
    // What is merged: on the batch branch, and on the branch production is
    // built from (an item released by itself never passes through the batch).
    const defaultBranch = await readDefaultBranch(repoPath, fetcher);
    const [batch, published, walks] = await Promise.all([
      readHistory(repoPath, batchBranch, fetcher),
      defaultBranch && defaultBranch !== batchBranch
        ? readHistory(repoPath, defaultBranch, fetcher)
        : Promise.resolve(null),
      readWalks(repoPath, defaultBranch ?? batchBranch, fetcher),
    ]);
    const batchCommits = batch?.commits ?? null;
    const defaultCommits = published?.commits ?? null;
    if (batchCommits === null) unread.push(`The commits on ${batchBranch} could not be read.`);
    history = published ?? (defaultBranch === batchBranch ? batch : null);
    for (const read of [batch, published]) {
      if (!read || read.complete) continue;
      unread.push(
        `${read.commits.length} commits are read so far and older ones are still coming in, so an item that was built earlier can show too little for a minute.`,
      );
    }
    evidence.defaultBranch = defaultBranch;
    evidence.mergedPulls = [...(batchCommits ?? []), ...(defaultCommits ?? [])].flatMap(
      (c) => pullNumberOf(c.title) ?? [],
    );
    const linked = new Set(prd.items.flatMap((i) => i.linked ?? []));
    const merged = [
      ...(defaultCommits ? mergedFrom(defaultCommits, defaultBranch!, linked) : []),
      ...mergedFrom(batchCommits ?? [], batchBranch, linked),
    ];
    // What is pushed and not merged, with the items its commits name.
    const mergedShas = new Set(
      [...(batchCommits ?? []), ...(defaultCommits ?? [])].map((c) => c.sha),
    );
    const open = await readOpenBranches(repoPath, batchBranch, fetcher, {
      skip: defaultBranch ? [defaultBranch] : [],
      mergedShas,
    });
    evidence.pullRequests = [...merged, ...open];
    // The build's own status list, from each branch that carries items.
    const carrying = open.filter((o) => (o.carries?.length ?? 0) > 0).slice(0, 2);
    statusLists = (
      await Promise.all(
        carrying.map(async (o) =>
          (await readStatusLists(repoPath, o.branch, fetcher)).map((list) => ({
            branch: o.branch,
            set: list.set,
            text: list.text,
            suggestions: parsePrdSuggestions(list.suggestions ?? ""),
            url: `${SOURCE_MIRROR}/${repoPath}/src/branch/${o.branch
              .split("/")
              .map(encodeURIComponent)
              .join("/")}/docs/walks/${encodeURIComponent(list.set)}/README.md`,
          })),
        ),
      )
    ).flat();
    if (walks === null) unread.push("The walk folders could not be read.");
    else evidence.walks = walks;
  }

  return {
    state: "ready",
    chosen,
    prd,
    evidence,
    unread,
    statusLists,
    sections: splitSections(chosen.text),
    repoPath,
    history,
    mirrorTests: new Map(),
  };
}
