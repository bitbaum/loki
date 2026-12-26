/**
 * Loads a project's PRD page: the file, then the evidence, then the statuses.
 *
 * Where the file comes from, in this order:
 *   1. a private folder on the server, `<LOKI_PRD_PRIVATE_ROOT>/<repository
 *      name>/<slug>/`, for a PRD that must not sit in a public repository
 *      (the redesign PRD names people and business figures, D44); it opens
 *      for the operator's own account only (private-root.ts);
 *   2. the project's repository, `docs/prd/<slug>/`, read from the source
 *      mirror on the batch branch.
 *
 *   3. the repository's ROADMAP.md: the plan when there is no other, and in the
 *      menu beside one that is (roadmap.ts);
 *   4. Loki itself, when the project has no file at all (own-plan.ts).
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
  listFolder,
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
  readPathChangedAt,
  readPathCommits,
  readPrdFile,
  readStatusLists,
  readWalks,
  setsOfPlan,
  type BranchCommit,
} from "./mirror";
import type { LiveCheck } from "@/lib/live-check/rules";
import type { BuildReader } from "./build-evidence";
import { privateRootOf, type PrdReader } from "./private-root";
import { clearSources, sourceOf, type PlanSource } from "./source";
import { clearHistory, readHistory, type BranchHistory } from "./history";
import { layItemChanges, type KeptChange } from "./item-layer";
import { buildPrdPage, type PrdPageData, type PrdStatusList } from "./page-data";
import { sectionIndex, splitSections, type PrdSection } from "./sections";
import { PRD_CHANGES_FILE, parsePrdChanges } from "./changes";
import { nowEntries } from "./now-block";
import { planName, type PrdPlanSummary } from "./at-a-glance";
import { emptyPlan, OWN_PLAN_FILE, OWN_PLAN_SLUG } from "./own-plan";
import { ROADMAP_FILE, ROADMAP_SLUG } from "./item-limits";
import { parseRoadmapPlan } from "./roadmap";
import { parsePrd, type ParsedPrd, type PrdItem } from "./parse";
import { readSessions, type SessionInfo, type SessionStateRow } from "./sessions";
import {
  builtPictures,
  bracketIds,
  mergeOf,
  type PrdEvidence,
  type PrdSession,
  type PrdTestResult,
} from "./status";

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
  | { state: "file-unreadable"; looked: string }
  /** The plan that was asked for by name is in none of the places. */
  | { state: "plan-missing"; slug: string; plans: string[] };

type PrdText = {
  slug: string;
  file: string;
  text: string;
  /** The change list kept beside the PRD (R5.8), when there is one. */
  changes?: string | null;
  /** When the file last changed, ISO. */
  changedAt?: string | null;
  /** Earlier versions kept beside it, by file name (R5.8). */
  versions?: string[];
  /** Set for a plan in the private folder: where. */
  dir?: string;
  /** Set for a plan in the repository: on which branch. */
  branch?: string;
};

/** Nothing in it: its items are the changes kept in Loki, laid over an empty list. */
const OWN_PLAN: PrdText = { slug: OWN_PLAN_SLUG, file: OWN_PLAN_FILE, text: "" };

const parsePlan = (plan: Pick<PrdText, "file" | "text">): ParsedPrd =>
  plan.file === OWN_PLAN_FILE
    ? emptyPlan()
    : plan.file === ROADMAP_FILE
      ? parseRoadmapPlan(plan.text)
      : parsePrd(plan.text);

/** The repository's ROADMAP.md as a plan, on the first of the branches that has one. */
async function readRoadmap(
  repoPath: string,
  branches: readonly (string | null)[],
  fetcher: typeof fetch,
): Promise<PrdText | null> {
  for (const branch of new Set(branches)) {
    if (!branch) continue;
    const text = await readPrdFile(repoPath, branch, ROADMAP_FILE, fetcher);
    if (!text || parseRoadmapPlan(text).items.length === 0) continue;
    const changedAt = await readPathChangedAt(repoPath, branch, ROADMAP_FILE, fetcher);
    return { slug: ROADMAP_SLUG, file: ROADMAP_FILE, branch, text, changedAt };
  }
  return null;
}

/** A kept version's file: `PRD.v5.9.md`, `X-PRD.v4-1255.md`, or anything in `versions/`. */
const KEPT_VERSION = /^(?:versions\/[\w.-]+\.md|[\w.-]*PRD\.v[\w.-]+\.md)$/i;

const versionFiles = (names: readonly string[]) =>
  names
    .filter((name) => KEPT_VERSION.test(name))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
    .slice(0, 60);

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
      const names = readdirSync(dir);
      const file = pickPrdFile(names);
      const kept = join(dir, "versions");
      if (file)
        found.push({
          slug,
          dir,
          changedAt: statSync(join(dir, file)).mtime.toISOString(),
          versions: versionFiles([
            ...names,
            ...(existsSync(kept) ? readdirSync(kept).map((name) => `versions/${name}`) : []),
          ]),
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
  from: typeof fetch = fetch,
  reader: PrdReader = {},
): Promise<string[]> {
  const repoPath = githubRepoPath(gitUrl);
  if (!repoPath) return [];
  const { fetcher } = await sourceOf(repoPath, reader.viewerId, from);
  const privateSlugs = readPrivatePrds(privateRootOf(reader), repoPath.split("/")[1]).map(
    (prd) => prd.slug,
  );
  const [batch, published] = await Promise.all([
    readBatchBranch(repoPath, fetcher),
    readDefaultBranch(repoPath, fetcher),
  ]);
  const branches = [...new Set([batch, published].filter((ref): ref is string => !!ref))];
  const publicLists = await Promise.all(branches.map((ref) => listPrds(repoPath, ref, fetcher)));
  const slugs = new Set([...privateSlugs, ...publicLists.flat().map((prd) => prd.slug)]);
  // The roadmap stays in the menu beside a plan; it is only read first without one.
  const roadmap = await readRoadmap(repoPath, [published, batch], fetcher);
  return [...[...slugs].sort(), ...(roadmap && !slugs.has(ROADMAP_SLUG) ? [ROADMAP_SLUG] : [])];
}

/** A plan in the repository, not read yet. */
type ListedPlan = PrdFileRef & { branch: string };

/**
 * The plan to show: the one asked for; else the project's main plan, the one
 * with the most items. A small side plan opened before it whenever it was the
 * one changed last. Of two equal ones: the one a session is building, else the
 * one changed last (R48).
 */
async function choosePlan(
  repoPath: string,
  kept: readonly PrdText[],
  listed: readonly ListedPlan[],
  want: { slug?: string; building?: readonly string[] },
  fetcher: typeof fetch,
): Promise<PrdText | ListedPlan | null> {
  const all: Array<PrdText | ListedPlan> = [...kept, ...listed];
  if (want.slug) return all.find((p) => p.slug === want.slug) ?? null;
  if (all.length < 2) return all[0] ?? null;
  const sizes = await Promise.all(
    all.map(async (p) => {
      const text = "text" in p ? p.text : await readPrdFile(repoPath, p.branch, p.path, fetcher);
      return text ? parsePrd(text).items.length : 0;
    }),
  );
  const largest = Math.max(...sizes);
  const main = all.filter((_, i) => sizes[i] === largest);
  const built = main.find((p) => want.building?.includes(p.slug));
  if (built || main.length < 2) return built ?? main[0]!;
  const times = await Promise.all(
    main.map((p) =>
      "text" in p
        ? (p.changedAt ?? null)
        : readPathChangedAt(repoPath, p.branch, p.path.replace(/\/[^/]+$/, ""), fetcher),
    ),
  );
  const at = (i: number) => (times[i] ? Date.parse(times[i]!) || 0 : 0);
  return main[main.map((_, i) => i).sort((a, b) => at(b) - at(a))[0]!]!;
}

/** The plan's text with what is kept beside it. */
async function readListedPlan(
  repoPath: string,
  plan: ListedPlan,
  fetcher: typeof fetch,
): Promise<PrdText | null> {
  const folder = plan.path.replace(/[^/]+$/, "");
  const [text, changes, changedAt, older] = await Promise.all([
    readPrdFile(repoPath, plan.branch, plan.path, fetcher),
    readPrdFile(repoPath, plan.branch, `${folder}${PRD_CHANGES_FILE}`, fetcher),
    readPathChangedAt(repoPath, plan.branch, plan.path, fetcher),
    listFolder(repoPath, plan.branch, `${folder}versions`, fetcher),
  ]);
  if (text === null) return null;
  return {
    slug: plan.slug,
    file: plan.path,
    branch: plan.branch,
    text,
    changes,
    changedAt,
    versions: versionFiles([...plan.beside, ...older.map((name) => `versions/${name}`)]),
  };
}

/** Other plans whose items are compared with this one's. */
const OTHERS_READ = 6;

/** The item IDs of the repository's other plans, by plan. */
async function otherPlanIds(
  repoPath: string,
  kept: readonly PrdText[],
  listed: readonly ListedPlan[],
  slug: string,
  fetcher: typeof fetch,
): Promise<Map<string, string[]>> {
  const idsOf = (text: string) => parsePrd(text).items.flatMap((i) => [i.id, ...i.alsoKnownAs]);
  const others = [...kept, ...listed].filter((p) => p.slug !== slug).slice(0, OTHERS_READ);
  const read = await Promise.all(
    others.map(async (p): Promise<[string, string[]]> => {
      const text = "text" in p ? p.text : await readPrdFile(repoPath, p.branch, p.path, fetcher);
      return [p.slug, text ? idsOf(text) : []];
    }),
  );
  return new Map(read);
}

/** The lowest hundred no plan has an item in: where a new plan's IDs start. */
export function freeHundred(ids: Iterable<string>): number | undefined {
  const used = new Set(
    [...ids].map((id) => Math.floor(Number(/^R-?(\d+)/.exec(id)?.[1] ?? 0) / 100)),
  );
  // Three digits: longer IDs are not recognised in prompts and commits.
  for (let h = 1; h <= 9; h++) if (!used.has(h)) return h * 100;
  return undefined;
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
  const slugs = await listProjectPrds(input.gitUrl, input.fetcher, input);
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
      built: counts.built + counts.verified + counts.live,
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
      walkSet: string;
      freeFrom: number | undefined;
      /** The branch production is built from, as far as it is read. */
      history: BranchHistory | null;
      /** A branch's older commits are still coming in. */
      partial?: boolean;
      /** What the mirror says of a commit's tests, asked once per read. */
      mirrorTests: Map<string, Promise<PrdTestResult | null>>;
      /** Commits that changed the plan's own file. */
      planCommits: string[];
    }
  | { state: "no-prd"; batchBranch: string | null }
  | { state: "file-unreadable"; looked: string }
  | { state: "plan-missing"; slug: string; plans: string[] };
const cache = new Map<string, { at: number; result: Mirrored }>();
/** What was read with the private folder is never the answer without it. */
const keyOf = (repoPath: string, root: string | undefined, plan: string) =>
  `${root ?? ""}|${repoPath}#${plan}`;

export function clearPrdCache(): void {
  cache.clear();
  clearHistory();
  clearSources();
}

export async function loadPrdPage(input: {
  gitUrl: string | null | undefined;
  /** Which PRD, when the project has several. Default: choosePlan. */
  slug?: string;
  /** Plans a session is building now: of two equally large ones, one of these is shown. */
  building?: readonly string[];
  /** Sessions started for an item, from the run records. */
  sessions?: PrdSession[];
  /** The project's session rows; their handoffs are read against this PRD. */
  sessionRows?: SessionStateRow[];
  /** What the list of sessions knows of each tab, by its lower-case name. */
  sessionInfo?: ReadonlyMap<string, SessionInfo>;
  /** Is this commit in the production build? Null when not known. */
  isLive?: (commit: string) => boolean | null;
  /** Asks GitHub for the tests and the site for its version (build-evidence). */
  build?: BuildReader;
  fetcher?: typeof fetch;
  viewerId?: PrdReader["viewerId"];
  privateRoot?: string;
  /** The reader's own kept changes to this PRD's items (item-layer). */
  keptFor?: (slug: string) => Promise<KeptChange[]>;
  /** What Loki or a person saw of its items on the live site (live-check). */
  liveChecksFor?: (slug: string) => Promise<LiveCheck[]>;
  now?: Date;
}): Promise<PrdLoadResult> {
  const repoPath = githubRepoPath(input.gitUrl);
  const own = input.slug === OWN_PLAN_SLUG;
  const ownItems = async () => (await input.keptFor?.(OWN_PLAN_SLUG).catch(() => [])) ?? [];
  if (!repoPath && !own)
    return (await ownItems()).length > 0
      ? loadPrdPage({ ...input, slug: OWN_PLAN_SLUG })
      : { state: "no-repository" };
  const source = repoPath ? await sourceOf(repoPath, input.viewerId, input.fetcher ?? fetch) : null;
  const fetcher = source?.fetcher ?? fetch;
  const now = input.now ?? new Date();
  const root = privateRootOf(input);
  const place = `${source?.scope ?? ""}${repoPath ?? ""}`;
  const cacheKey = keyOf(place, root, input.slug ?? `~${input.building?.[0] ?? ""}`);
  // Sessions change by the second and are passed in; only the mirror's part
  // is cached, and every answer is built with the caller's sessions.
  const hit = cache.get(cacheKey);
  let mirrored: Mirrored | null = hit && now.getTime() - hit.at < CACHE_TTL_MS ? hit.result : null;
  if (!mirrored) {
    mirrored = repoPath
      ? await readMirrored(repoPath, input, source!, root)
      : withoutRepository(OWN_PLAN);
    if (!mirrored) return { state: "unreadable" };
    cache.set(cacheKey, { at: now.getTime(), result: mirrored });
    // Shown without being named: the next reads name it.
    if (mirrored.state === "ready")
      cache.set(keyOf(place, root, mirrored.chosen.slug), {
        at: now.getTime(),
        result: mirrored,
      });
  }
  // No plan in the repository: the one kept in Loki, when something is in it.
  if (mirrored.state === "no-prd" && !own && (await ownItems()).length > 0)
    return loadPrdPage({ ...input, slug: OWN_PLAN_SLUG });
  if (mirrored.state !== "ready") return mirrored;

  const { chosen, unread } = mirrored;
  // A failed read of the changes shows the file as it is.
  const kept = (await input.keptFor?.(chosen.slug).catch(() => [])) ?? [];
  // Laid before the statuses are read, so an added item gets its own.
  const prd = { ...mirrored.prd, items: layItemChanges(mirrored.prd.items, kept) };
  // Everything in it was taken out again: there is no plan.
  if (own && prd.items.length === 0)
    return repoPath
      ? { state: "no-prd", batchBranch: mirrored.evidence.batchBranch }
      : { state: "no-repository" };
  const merges = withLateLinks(mirrored, prd.items);
  const known = prd.items.flatMap((i) => [i.id, ...i.alsoKnownAs]);
  const read = readSessions(
    input.sessionRows ?? [],
    known,
    (tab) => input.sessionInfo?.get(tab.toLowerCase()) ?? null,
  );
  const started = (input.sessions ?? []).filter((s) => !s.plan || s.plan === chosen.slug);
  // The project has other sessions too: only one that builds this plan, by
  // its mark or by the items it names, reports here.
  const reports = read.reports.flatMap((report) => {
    const mark = started.find((s) => s.tab.toLowerCase() === report.tab.toLowerCase());
    if (!mark && report.claims.length + report.workingOn.length === 0) return [];
    return [
      {
        ...report,
        title: report.title ?? mark?.title ?? null,
        channel: report.channel ?? mark?.channel ?? null,
        runId: mark?.runId ?? report.runId ?? null,
        builds: mark?.itemId ?? null,
      },
    ];
  });
  const [proof, isLive, liveChecks] = await Promise.all([
    readProof({ ...mirrored, evidence: merges }, prd.items, input.build, fetcher),
    input.isLive ?? readIsLive(mirrored.history, input.build),
    // Unread is no check at all: nothing is then called seen working.
    input.liveChecksFor?.(chosen.slug).catch((): LiveCheck[] => []),
  ]);
  const evidence: PrdEvidence = {
    ...merges,
    ...proof,
    sessions: [...started, ...read.sessions],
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
      reports,
      fileChangedAt: chosen.changedAt,
      private: chosen.dir !== undefined,
      published: mirrored.history?.commits ?? null,
      partial: mirrored.partial,
      planCommits: mirrored.planCommits,
      walkSet: mirrored.walkSet,
      freeFrom: mirrored.freeFrom,
      namedIds: namedIds(mirrored.history?.commits ?? []),
      versions: chosen.versions,
      statusLists: mirrored.statusLists,
      changes: parsePrdChanges(chosen.changes ?? ""),
      nowList: nowEntries(chosen.text),
      own: kept,
      liveChecks,
      sections: sectionIndex(mirrored.sections),
      now,
    }),
  };
}

type Ready = Extract<Mirrored, { state: "ready" }>;

/** A plan with nothing to read evidence from: what its people say is all there is. */
const withoutRepository = (chosen: PrdText): Ready => ({
  state: "ready",
  chosen,
  prd: parsePlan(chosen),
  evidence: {
    pullRequests: [],
    sessions: [],
    walks: {},
    tests: {},
    isLive: () => null,
    batchBranch: "main",
    defaultBranch: null,
  },
  unread: [],
  statusLists: [],
  sections: [],
  repoPath: "",
  walkSet: chosen.slug,
  freeFrom: undefined,
  history: null,
  mirrorTests: new Map(),
  planCommits: [],
});

/**
 * The evidence with the merges a person linked on the page. The mirror's part
 * is read with the file's own links; a link laid over it since names a pull
 * request nobody looked for then.
 */
export function withLateLinks(
  mirrored: Pick<Ready, "evidence" | "history">,
  items: readonly PrdItem[],
): PrdEvidence {
  const { evidence, history } = mirrored;
  const had = new Set(evidence.pullRequests.flatMap((pr) => pr.number ?? []));
  const late = new Set(items.flatMap((i) => i.linked ?? []).filter((n) => !had.has(n)));
  if (late.size === 0 || !history) return evidence;
  const found = mergedFrom(
    history.commits,
    evidence.defaultBranch ?? evidence.batchBranch,
    late,
  ).filter((pr) => pr.number !== null && late.has(pr.number));
  return { ...evidence, pullRequests: [...evidence.pullRequests, ...found] };
}

/** Every item ID the merged commits name, in whichever plan. */
export function namedIds(commits: readonly BranchCommit[]): string[] {
  return [
    ...new Set(
      commits.flatMap((c) => [
        ...bracketIds(c.title),
        ...(c.items ?? []).map((named) => named.split(" ").at(-1)!),
      ]),
    ),
  ];
}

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
 * A project's PRD in sections, as written, for "Read the full PRD": the file
 * the page was built from (the cache is shared), or a kept version of it. Null
 * when it cannot be read. Only a version the plan's own folder lists is opened.
 */
export async function loadPrdSections(
  input: PrdFileInput & { version?: string },
): Promise<PrdSection[] | null> {
  const ready = await readReadyPrd(input);
  if (!ready || !input.version) return ready?.sections ?? null;
  const { chosen, repoPath } = ready;
  if (!chosen.versions?.includes(input.version)) return null;
  const { fetcher, scope } = await sourceOf(repoPath, input.viewerId, input.fetcher ?? fetch);
  const key = `${scope}${repoPath}#${chosen.slug}#${input.version}`;
  let text = keptVersions.get(key) ?? null;
  if (text === null) {
    if (chosen.dir) {
      try {
        text = readFileSync(join(chosen.dir, input.version), "utf8");
      } catch {
        return null;
      }
    } else {
      const path = chosen.file.replace(/[^/]+$/, input.version);
      text = await readPrdFile(repoPath, chosen.branch!, path, fetcher);
    }
    if (text === null) return null;
    if (keptVersions.size >= 20) keptVersions.clear();
    keptVersions.set(key, text);
  }
  return splitSections(text);
}

/** A kept version does not change once written. */
const keptVersions = new Map<string, string>();

/** The whole file as written, from the same cache: what an item is based on is read in it. */
export async function loadPrdText(input: PrdFileInput): Promise<string | null> {
  return (await readReadyPrd(input))?.chosen.text ?? null;
}

type PrdFileInput = {
  gitUrl: string | null | undefined;
  slug?: string;
  fetcher?: typeof fetch;
} & PrdReader;

async function readReadyPrd(
  input: PrdFileInput,
): Promise<Extract<Mirrored, { state: "ready" }> | null> {
  const repoPath = githubRepoPath(input.gitUrl);
  if (!repoPath) return null;
  const root = privateRootOf(input);
  const source = await sourceOf(repoPath, input.viewerId, input.fetcher ?? fetch);
  const cacheKey = keyOf(`${source.scope}${repoPath}`, root, input.slug ?? "~");
  const hit = cache.get(cacheKey);
  const mirrored =
    hit && Date.now() - hit.at < CACHE_TTL_MS
      ? hit.result
      : await readMirrored(repoPath, input, source, root);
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
    if (!statSync(root).isDirectory()) return "the private folder for PRDs is not a folder";
  } catch {
    return "the private folder for PRDs is gone or cannot be opened";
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
    return slugs.length > 0
      ? "this project's private folders hold no PRD file that could be found"
      : null;
  } catch {
    return "this project's private folder cannot be read";
  }
}

/** Null when the mirror did not answer. */
async function readMirrored(
  repoPath: string,
  want: { slug?: string; building?: readonly string[] },
  { fetcher, scope: readAs, link }: PlanSource,
  root: string | undefined,
): Promise<Mirrored | null> {
  const batchBranch = await readBatchBranch(repoPath, fetcher);
  const repoName = repoPath.split("/")[1];
  const problem = privateFolderProblem(root, repoName);
  const kept = readPrivatePrds(root, repoName);
  // The batch branch first, then the branch production is built from: a
  // `next` that lags behind main has no PRD yet, and "no PRD" would then be
  // said about a repository that has one (seen 16 Dec 2026).
  const defaultBranch = await readDefaultBranch(repoPath, fetcher);
  const listed: ListedPlan[] = [];
  for (const branch of new Set([batchBranch, defaultBranch].filter((b): b is string => !!b))) {
    for (const ref of await listPrds(repoPath, branch, fetcher)) {
      if ([...kept, ...listed].some((p) => p.slug === ref.slug)) continue;
      listed.push({ ...ref, branch });
    }
  }
  listed.sort((x, y) => x.slug.localeCompare(y.slug));

  // Read first only when there is no other plan, and always when it is asked for.
  const known = [...kept, ...listed].map((p) => p.slug);
  if (
    known.length === 0
      ? want.slug !== OWN_PLAN_SLUG
      : want.slug === ROADMAP_SLUG && !known.includes(ROADMAP_SLUG)
  ) {
    const roadmap = await readRoadmap(repoPath, [defaultBranch, batchBranch], fetcher);
    if (roadmap) kept.push(roadmap);
  }

  const plan =
    want.slug === OWN_PLAN_SLUG
      ? OWN_PLAN
      : await choosePlan(repoPath, kept, listed, want, fetcher);
  if (!plan) {
    if (problem) return { state: "file-unreadable", looked: problem };
    if (!batchBranch) return null;
    const plans = [...kept, ...listed].map((p) => p.slug);
    // Another plan is never shown in its place without a word.
    if (want.slug && plans.length > 0) return { state: "plan-missing", slug: want.slug, plans };
    return { state: "no-prd", batchBranch };
  }
  const chosen = "text" in plan ? plan : await readListedPlan(repoPath, plan, fetcher);
  if (!chosen) return null;

  const prd = parsePlan(chosen);
  const unread: string[] = [];
  if (problem) unread.push(`A plan may be missing from the list: ${problem}.`);
  const ids = new Set(prd.items.flatMap((i) => [i.id, ...i.alsoKnownAs]));
  const otherIds = await otherPlanIds(repoPath, kept, listed, chosen.slug, fetcher);
  const scope = { slug: chosen.slug, others: [...otherIds.keys()] };
  for (const [other, theirs] of otherIds) {
    const shared = [...new Set(theirs)].filter((id) => ids.has(id));
    if (shared.length === 0) continue;
    const names = shared.slice(0, 3).join(", ");
    const more = shared.length > 3 ? ` and ${shared.length - 3} more` : "";
    unread.push(
      `${names}${more} ${shared.length === 1 ? "is" : "are"} also in the plan "${planName(other)}". Merged work that does not name its plan counts for both.`,
    );
  }
  let walkSet = chosen.slug;
  const evidence: PrdEvidence = {
    pullRequests: [],
    sessions: [],
    walks: {},
    tests: {},
    isLive: () => null,
    batchBranch: batchBranch ?? "main",
    defaultBranch: null,
  };
  const statusLists: PrdStatusList[] = [];
  let history: BranchHistory | null = null;
  let partial = false;

  if (!batchBranch) {
    unread.push("The repository's branches could not be read, so no build evidence is shown.");
  } else {
    // What is merged: on the batch branch, and on the branch production is
    // built from (an item released by itself never passes through the batch).
    const [batch, published, walks] = await Promise.all([
      readHistory(repoPath, batchBranch, fetcher, readAs),
      defaultBranch && defaultBranch !== batchBranch
        ? readHistory(repoPath, defaultBranch, fetcher, readAs)
        : Promise.resolve(null),
      readWalks(repoPath, defaultBranch ?? batchBranch, fetcher),
    ]);
    const batchCommits = batch?.commits ?? null;
    const defaultCommits = published?.commits ?? null;
    if (batchCommits === null) unread.push(`The commits on ${batchBranch} could not be read.`);
    history = published ?? (defaultBranch === batchBranch ? batch : null);
    for (const read of [batch, published]) {
      if (!read || read.complete) continue;
      partial ||= read.reading;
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
      ...(defaultCommits ? mergedFrom(defaultCommits, defaultBranch!, linked, scope) : []),
      ...mergedFrom(batchCommits ?? [], batchBranch, linked, scope),
    ];
    // What is pushed and not merged, with the items its commits name.
    const mergedShas = new Set(
      [...(batchCommits ?? []), ...(defaultCommits ?? [])].map((c) => c.sha),
    );
    const open = await readOpenBranches(repoPath, batchBranch, fetcher, {
      skip: defaultBranch ? [defaultBranch] : [],
      mergedShas,
      scope,
    });
    evidence.pullRequests = [
      ...merged,
      ...open.map((o) => (o.url ? { ...o, url: link(o.url) } : o)),
    ];
    const sets = walks ? setsOfPlan(walks, ids, scope) : [];
    if (walks === null) unread.push("The walk folders could not be read.");
    else
      for (const set of sets)
        for (const [id, walk] of Object.entries(walks[set]!)) {
          const had = evidence.walks[id];
          const at = ["docs", "walks", set, id].map(encodeURIComponent).join("/");
          const ref = (defaultBranch ?? batchBranch).split("/").map(encodeURIComponent).join("/");
          const now = builtPictures(walk.files, (file) =>
            link(
              `${SOURCE_MIRROR}/${repoPath}/raw/branch/${ref}/${at}/${file.split("/").map(encodeURIComponent).join("/")}`,
            ),
          );
          evidence.walks[id] = {
            files: [...(had?.files ?? []), ...walk.files],
            // The newest set that has pictures: an older plan's are of an older page.
            pictures: now.phone.length + now.wide.length > 0 ? now : had?.pictures,
          };
        }
    // The build's own status list and what it suggests: from the branches that
    // carry items, then from the merged one. A set new on a branch counts too.
    const wanted = (set: string) =>
      sets.includes(set) || (!walks?.[set] && !scope.others.includes(set));
    const carrying = open.filter((o) => (o.carries?.length ?? 0) > 0).slice(0, 2);
    const branches = [...new Set([...carrying.map((o) => o.branch), defaultBranch ?? batchBranch])];
    const lists = await Promise.all(
      branches.map(async (branch) =>
        (await readStatusLists(repoPath, branch, fetcher, wanted)).map((list) => ({
          branch,
          set: list.set,
          text: list.text,
          suggestions: parsePrdSuggestions(list.suggestions ?? ""),
          url: link(
            `${SOURCE_MIRROR}/${repoPath}/src/branch/${branch
              .split("/")
              .map(encodeURIComponent)
              .join("/")}/docs/walks/${encodeURIComponent(list.set)}/README.md`,
          ),
        })),
      ),
    );
    for (const list of lists.flat())
      if (!statusLists.some((had) => had.set === list.set)) statusLists.push(list);
    if (!sets.includes(chosen.slug)) walkSet = statusLists[0]?.set ?? sets.at(-1) ?? chosen.slug;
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
    walkSet,
    partial,
    freeFrom: freeHundred([...ids, ...[...otherIds.values()].flat()]),
    history,
    mirrorTests: new Map(),
    // A change that ticks or writes the roadmap was planned, whichever plan is open.
    planCommits: (
      await Promise.all(
        [
          ...(chosen.branch && !chosen.dir ? [{ on: chosen.branch, file: chosen.file }] : []),
          ...(chosen.file === ROADMAP_FILE
            ? []
            : [{ on: defaultBranch ?? batchBranch ?? "main", file: ROADMAP_FILE }]),
        ].map(({ on, file }) => readPathCommits(repoPath, on, file, fetcher)),
      )
    ).flat(),
  };
}
