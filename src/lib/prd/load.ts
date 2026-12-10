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
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { githubRepoPath } from "@/lib/register/repo-records";
import {
  listPrds,
  pickPrdFile,
  readBatchBranch,
  readChecks,
  readMerged,
  readOpenBranches,
  readPrdFile,
  readWalks,
} from "./mirror";
import { buildPrdPage, type PrdPageData } from "./page-data";
import { parsePrd, type ParsedPrd } from "./parse";
import { readSessions, type SessionStateRow } from "./sessions";
import { itemIdsOf, type PrdEvidence, type PrdSession, type PrdTestResult } from "./status";

export const PRD_PRIVATE_ROOT_ENV = "LOKI_PRD_PRIVATE_ROOT";

export type PrdLoadResult =
  | { state: "ready"; data: PrdPageData }
  /** The project has no repository Loki can read. */
  | { state: "no-repository" }
  /** The repository has no PRD yet. */
  | { state: "no-prd"; batchBranch: string | null }
  /** The mirror did not answer. */
  | { state: "unreadable" };

type PrdText = { slug: string; file: string; text: string };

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
        });
    } catch {
      // A folder that cannot be read is skipped; the repository is still tried.
    }
  }
  return found;
}

const CACHE_TTL_MS = 60_000;
/** The mirror's part of a page: the file and the merged-work evidence. */
type Mirrored =
  | { state: "ready"; chosen: PrdText; prd: ParsedPrd; evidence: PrdEvidence; unread: string[] }
  | { state: "no-prd"; batchBranch: string | null };
const cache = new Map<string, { at: number; result: Mirrored }>();

export function clearPrdCache(): void {
  cache.clear();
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
  fetcher?: typeof fetch;
  privateRoot?: string;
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
  if (mirrored.state === "no-prd") return mirrored;

  const { prd, chosen, unread } = mirrored;
  const known = prd.items.flatMap((i) => [i.id, ...i.alsoKnownAs]);
  const read = readSessions(input.sessionRows ?? [], known);
  const evidence: PrdEvidence = {
    ...mirrored.evidence,
    sessions: [...(input.sessions ?? []), ...read.sessions],
    isLive: input.isLive ?? (() => null),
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
      now,
    }),
  };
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
  const privatePrds = readPrivatePrds(privateRoot ?? process.env[PRD_PRIVATE_ROOT_ENV], repoName);

  let chosen: PrdText | null =
    (slug ? privatePrds.find((p) => p.slug === slug) : privatePrds[0]) ?? null;
  if (!chosen) {
    if (!batchBranch) return null;
    const listed = (await listPrds(repoPath, batchBranch, fetcher)).sort((a, b) =>
      a.slug.localeCompare(b.slug),
    );
    const ref = slug ? listed.find((p) => p.slug === slug) : listed[0];
    if (!ref) return { state: "no-prd", batchBranch };
    const text = await readPrdFile(repoPath, batchBranch, ref.path, fetcher);
    if (text === null) return null;
    chosen = { slug: ref.slug, file: ref.path, text };
  }

  const prd = parsePrd(chosen.text);
  const unread: string[] = [];
  const evidence: PrdEvidence = {
    pullRequests: [],
    sessions: [],
    walks: {},
    tests: {},
    isLive: () => null,
    batchBranch: batchBranch ?? "next",
  };

  if (!batchBranch) {
    unread.push("The repository's branches could not be read, so no build evidence is shown.");
  } else {
    const [merged, open, walks] = await Promise.all([
      readMerged(repoPath, batchBranch, fetcher),
      readOpenBranches(repoPath, batchBranch, fetcher),
      readWalks(repoPath, batchBranch, fetcher),
    ]);
    evidence.pullRequests = [...merged, ...open];
    if (walks === null) unread.push("The walk folders could not be read.");
    else evidence.walks = walks;

    // Checks, once per merge commit that an item of this PRD needs.
    const known = new Set(prd.items.flatMap((i) => [i.id, ...i.alsoKnownAs]));
    const wanted = new Map<string, string[]>();
    for (const pr of merged) {
      if (!pr.mergeCommit) continue;
      const ids = itemIdsOf(pr).filter((id) => known.has(id));
      if (ids.length > 0 && !wanted.has(pr.mergeCommit)) wanted.set(pr.mergeCommit, ids);
    }
    const results = await Promise.all(
      [...wanted.keys()].map((commit) => readChecks(repoPath, commit, fetcher)),
    );
    const tests: Record<string, PrdTestResult[]> = {};
    [...wanted.values()].forEach((ids, i) => {
      const result = results[i];
      if (!result) return;
      for (const id of ids) (tests[id] ??= []).push(result);
    });
    // An alias row reads its checks under its first ID.
    for (const item of prd.items) {
      for (const alias of item.alsoKnownAs) {
        if (tests[alias]) (tests[item.id] ??= []).push(...tests[alias]);
      }
    }
    evidence.tests = tests;
  }

  return { state: "ready", chosen, prd, evidence, unread };
}
