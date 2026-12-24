/**
 * Read a project's walkthrough: the file beside its PRD, with this account's
 * kept changes laid over it.
 *
 * Found the way a PRD is found (src/lib/prd/load.ts): the private folder
 * first, then the source mirror on the batch branch. Read-only.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readPrivatePrds } from "@/lib/prd/load";
import { privateRootOf, type PrdReader } from "@/lib/prd/private-root";
import { listPrds, readBatchBranch, readDefaultBranch, readPrdFile } from "@/lib/prd/mirror";
import { githubRepoPath } from "@/lib/register/repo-records";
import { PathSchema, WalkthroughSchema, type WalkPath, type Walkthrough } from "./model";
import { withEvidence, type PieceFrom, type PlanItem } from "./state";

export const WALKTHROUGH_FILE = "WALKTHROUGH.json";

export type KeptChange = { pathId: string; comment: string; path: unknown; createdAt: Date };

export type WalkthroughLoad =
  /**
   * No repository. `draw` is there when a plan can be drawn from what the
   * person writes (draft.ts), with what they have written so far.
   */
  | { state: "no-repo"; draw?: { name: string; brief: string } }
  | { state: "unreachable" }
  /** The project has PRDs (or none) and no walkthrough for this one yet. */
  | { state: "none"; repoPath: string; slug: string | null; slugs: string[] }
  | { state: "broken"; repoPath: string; slug: string; reason: string }
  | {
      state: "ok";
      repoPath: string;
      slug: string;
      slugs: string[];
      walkthrough: Walkthrough;
      /** Per path: the comments this account's kept changes came from, oldest first. */
      changed: Record<string, string[]>;
      /** Per path: whether its state came from the PRD item's evidence or the file (R955). */
      from: Record<string, PieceFrom>;
      /** PRD items no path delivers yet. */
      undrawn: Array<{ id: string; title: string }>;
    };

/**
 * Pure: lay kept changes over the file. Per path the newest change that still
 * fits wins; one that no longer fits (the shape moved on) or whose path left
 * the file is skipped, never shown broken.
 */
export function withKeptChanges(
  base: Walkthrough,
  kept: readonly KeptChange[],
): { walkthrough: Walkthrough; changed: Record<string, string[]> } {
  const newestFirst = [...kept].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const changed: Record<string, string[]> = {};
  const chosen = new Map<string, WalkPath>();
  for (const k of newestFirst) {
    const was = base.paths.find((p) => p.id === k.pathId);
    if (!was) continue;
    const parsed = PathSchema.safeParse(k.path);
    if (!parsed.success) continue;
    (changed[k.pathId] ??= []).unshift(k.comment);
    if (!chosen.has(k.pathId))
      chosen.set(k.pathId, { ...parsed.data, id: was.id, status: was.status, item: was.item });
  }
  return {
    walkthrough: { ...base, paths: base.paths.map((p) => chosen.get(p.id) ?? p) },
    changed,
  };
}

function parseFile(text: string): { ok: true; w: Walkthrough } | { ok: false; reason: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: "The file is not valid JSON." };
  }
  const parsed = WalkthroughSchema.safeParse(value);
  if (parsed.success) return { ok: true, w: parsed.data };
  const first = parsed.error.issues[0];
  return {
    ok: false,
    reason: `${first?.path.join(".") ?? "file"}: ${first?.message ?? "does not fit"}`,
  };
}

export async function loadWalkthrough(input: {
  gitUrl: string | null | undefined;
  slug?: string;
  kept?: (repoPath: string, slug: string) => Promise<KeptChange[]>;
  /** The PRD's items with their status from evidence; null when it cannot be read. */
  items?: (slug: string) => Promise<PlanItem[] | null>;
  fetcher?: typeof fetch;
  viewerId?: PrdReader["viewerId"];
  privateRoot?: string;
}): Promise<WalkthroughLoad> {
  const repoPath = input.gitUrl ? githubRepoPath(input.gitUrl) : null;
  if (!repoPath) return { state: "no-repo" };
  const fetcher = input.fetcher ?? fetch;
  const repoName = repoPath.split("/")[1]!;
  const root = privateRootOf(input);

  // Where the file may be, in order: the private folder, the batch branch
  // (`next` when the repository has one), then the default branch. The default
  // branch is asked too because a `next` that lags behind main has no file yet:
  // on 15 Dec 2026 Loki's own `next` was two days old and held no PRD at all.
  const batch = await readBatchBranch(repoPath, fetcher);
  if (!batch) return { state: "unreachable" };
  const main = await readDefaultBranch(repoPath, fetcher);
  const refs = [...new Set([batch, main].filter((r): r is string => !!r))];
  const privateSlugs = readPrivatePrds(root, repoName).map((p) => p.slug);
  const listed = (await Promise.all(refs.map((r) => listPrds(repoPath, r, fetcher)))).flat();
  const slugs = [...new Set([...privateSlugs, ...listed.map((p) => p.slug).sort()])];

  const readFor = async (slug: string): Promise<string | null> => {
    if (!/^[\w.-]+$/.test(slug)) return null;
    const privateFile =
      root && /^[\w.-]+$/.test(repoName) ? join(root, repoName, slug, WALKTHROUGH_FILE) : null;
    if (privateFile && existsSync(privateFile)) return readFileSync(privateFile, "utf8");
    for (const ref of refs) {
      const text = await readPrdFile(
        repoPath,
        ref,
        `docs/prd/${slug}/${WALKTHROUGH_FILE}`,
        fetcher,
      );
      if (text !== null) return text;
    }
    return null;
  };

  // No PRD named: the first one that has a walkthrough, so the page opens on
  // something drawn rather than on "none yet" beside a PRD that has one.
  let slug = input.slug ?? null;
  let text: string | null = null;
  if (slug) text = await readFor(slug);
  else
    for (const candidate of slugs.slice(0, 8)) {
      text = await readFor(candidate);
      if (text !== null) {
        slug = candidate;
        break;
      }
    }
  slug ??= slugs[0] ?? null;
  if (!slug) return { state: "none", repoPath, slug: null, slugs };
  if (text === null) return { state: "none", repoPath, slug, slugs };

  const file = parseFile(text);
  if (!file.ok) return { state: "broken", repoPath, slug, reason: file.reason };
  // The state is laid on first, so a kept change (which keeps the path's
  // status) carries the state the evidence gave.
  const items = input.items ? await input.items(slug).catch(() => null) : null;
  const planned = withEvidence(file.w, items);
  const kept = input.kept ? await input.kept(repoPath, slug) : [];
  return {
    state: "ok",
    repoPath,
    slug,
    slugs,
    ...withKeptChanges(planned.walkthrough, kept),
    from: planned.from,
    undrawn: planned.undrawn,
  };
}
