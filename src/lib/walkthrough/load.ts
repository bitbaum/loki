/**
 * Read a project's walkthrough: the file beside its PRD, with this account's
 * kept changes laid over it.
 *
 * Found the way a PRD is found (src/lib/prd/load.ts): the private folder
 * first, then the source mirror on the batch branch. Read-only.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PRD_PRIVATE_ROOT_ENV } from "@/lib/prd/load";
import { listPrds, readBatchBranch, readPrdFile } from "@/lib/prd/mirror";
import { githubRepoPath } from "@/lib/register/repo-records";
import { PathSchema, WalkthroughSchema, type WalkPath, type Walkthrough } from "./model";

export const WALKTHROUGH_FILE = "WALKTHROUGH.json";

export type KeptChange = { pathId: string; comment: string; path: unknown; createdAt: Date };

export type WalkthroughLoad =
  | { state: "no-repo" }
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
  fetcher?: typeof fetch;
  privateRoot?: string;
}): Promise<WalkthroughLoad> {
  const repoPath = input.gitUrl ? githubRepoPath(input.gitUrl) : null;
  if (!repoPath) return { state: "no-repo" };
  const fetcher = input.fetcher ?? fetch;
  const repoName = repoPath.split("/")[1]!;
  const root = input.privateRoot ?? process.env[PRD_PRIVATE_ROOT_ENV];

  const ref = await readBatchBranch(repoPath, fetcher);
  if (!ref) return { state: "unreachable" };
  const slugs = (await listPrds(repoPath, ref, fetcher)).map((p) => p.slug).sort();
  const slug = input.slug ?? slugs[0] ?? null;
  if (!slug || !/^[\w.-]+$/.test(slug)) return { state: "none", repoPath, slug: null, slugs };

  const privateFile =
    root && /^[\w.-]+$/.test(repoName) ? join(root, repoName, slug, WALKTHROUGH_FILE) : null;
  const text =
    privateFile && existsSync(privateFile)
      ? readFileSync(privateFile, "utf8")
      : await readPrdFile(repoPath, ref, `docs/prd/${slug}/${WALKTHROUGH_FILE}`, fetcher);
  if (text === null) return { state: "none", repoPath, slug, slugs };

  const file = parseFile(text);
  if (!file.ok) return { state: "broken", repoPath, slug, reason: file.reason };
  const kept = input.kept ? await input.kept(repoPath, slug) : [];
  return { state: "ok", repoPath, slug, slugs, ...withKeptChanges(file.w, kept) };
}
