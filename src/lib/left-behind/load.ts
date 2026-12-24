/**
 * What nobody has touched for 14 days, read for one project and for all of an
 * account's projects (PRD compute-continuity R941). The rules are in model.ts.
 */
import { listLeftBehindDecisions } from "@/db/queries/left-behind-decisions";
import { getUserProjects } from "@/db/queries/user-projects";
import { listRepoWalkthroughRevisions } from "@/db/queries/walkthrough-revisions";
import { keepAndRefresh } from "@/lib/keep-and-refresh";
import { listProjectPrds, loadPrdPage } from "@/lib/prd/load";
import { readBatchBranch, readBranchCommits, readDefaultBranch } from "@/lib/prd/mirror";
import { itemIdsOf } from "@/lib/prd/status";
import { projectTitle } from "@/lib/project-display";
import { githubRepoPath } from "@/lib/register/repo-records";
import { loadWalkthrough } from "@/lib/walkthrough/load";
import { planItemsOf } from "@/lib/walkthrough/state";
import {
  LEFT_KINDS,
  leftBehind,
  type ChangedPiece,
  type Decision,
  type LeftBehind,
  type LeftThing,
  type UnstartedPlan,
} from "./model";
import { readBranchTips } from "./read";

export type LeftBehindRead =
  { state: "ok"; list: LeftBehind } | { state: "no-repo" | "unreachable" };

/** Drawings this account changed and that are still not built, by "<slug>/<path id>". */
async function changedPieces(
  userId: string,
  repoPath: string,
  gitUrl: string | null | undefined,
): Promise<ChangedPiece[]> {
  const rows = await listRepoWalkthroughRevisions({ userId, repoPath }).catch(() => []);
  const newest = new Map<string, { slug: string; pathId: string; at: Date; changes: number }>();
  for (const r of rows) {
    const key = `${r.slug}/${r.pathId}`;
    const had = newest.get(key);
    // Rows come newest first, so the first seen is the newest.
    if (had) had.changes += 1;
    else newest.set(key, { slug: r.slug, pathId: r.pathId, at: r.createdAt, changes: 1 });
  }
  const out: ChangedPiece[] = [];
  const slugs = [...new Set([...newest.values()].map((n) => n.slug))].slice(0, 4);
  for (const slug of slugs) {
    const walk = await loadWalkthrough({
      gitUrl,
      viewerId: userId,
      slug,
      items: async (s) => {
        const prd = await loadPrdPage({ gitUrl, viewerId: userId, slug: s });
        if (prd.state !== "ready") return null;
        return planItemsOf(prd.data.phases);
      },
    }).catch(() => null);
    if (walk?.state !== "ok") continue;
    for (const path of walk.walkthrough.paths) {
      const n = newest.get(`${slug}/${path.id}`);
      // Built or being built: the change went somewhere.
      if (!n || path.status !== "proposal") continue;
      out.push({
        pathId: `${slug}/${path.id}`,
        title: path.title,
        at: n.at.toISOString(),
        changes: n.changes,
      });
    }
  }
  return out;
}

/** Plans read for one project. */
const PLANS_READ = 8;

/**
 * Plans with items nobody started. An item with a branch, a session or a merge
 * has another status, and its branch is on the list by itself. One plan after
 * another: each reads the same branches from the mirror.
 */
async function unstartedPlans(
  userId: string,
  gitUrl: string | null | undefined,
): Promise<UnstartedPlan[]> {
  const out: UnstartedPlan[] = [];
  const slugs = await listProjectPrds(gitUrl, fetch, { viewerId: userId }).catch(() => []);
  for (const slug of slugs.slice(0, PLANS_READ)) {
    const prd = await loadPrdPage({ gitUrl, viewerId: userId, slug }).catch(() => null);
    // No time: its age is not known, and unknown is not "old".
    if (prd?.state !== "ready" || !prd.data.changedAt) continue;
    out.push({
      slug,
      title: prd.data.title ?? slug,
      at: prd.data.changedAt,
      items: prd.data.phases.flatMap((ph) =>
        ph.items.filter((i) => i.status === "not-started").map((i) => i.id),
      ),
    });
  }
  return out;
}

/** What the repository says, without the account's own decisions about it. */
async function readRepo(userId: string, repoPath: string, gitUrl: string | null | undefined) {
  const [batch, main] = await Promise.all([readBatchBranch(repoPath), readDefaultBranch(repoPath)]);
  const skip = [batch, main].filter((b): b is string => !!b);
  const branches = await readBranchTips(repoPath, skip);
  if (!branches) return null;
  const [commits, pieces, plans] = await Promise.all([
    main ? readBranchCommits(repoPath, main) : null,
    changedPieces(userId, repoPath, gitUrl),
    unstartedPlans(userId, gitUrl),
  ]);
  return { branches, mergedTitles: (commits ?? []).map((c) => c.title), pieces, plans };
}

/** Things here are 14 days old at least, and reading every project takes half
 *  a minute: the last reading is shown at once. Decisions are never kept. */
const keptRepo = keepAndRefresh<NonNullable<Awaited<ReturnType<typeof readRepo>>>>({
  freshMs: 10 * 60_000,
  keepMs: 24 * 3_600_000,
  max: 500,
});

/** What nobody has touched for 14 days on one project, as this account sees it. */
export async function loadLeftBehind(ctx: {
  userId: string;
  gitUrl: string | null | undefined;
  repoPath: string | null;
}): Promise<LeftBehindRead> {
  const { userId, gitUrl, repoPath } = ctx;
  if (!repoPath) return { state: "no-repo" };
  const [found, rows] = await Promise.all([
    keptRepo(`${userId} ${repoPath}`, () => readRepo(userId, repoPath, gitUrl)),
    listLeftBehindDecisions({ userId, repoPath }).catch(() => []),
  ]);
  if (!found) return { state: "unreachable" };
  const decisions: Decision[] = rows
    .filter((r) => LEFT_KINDS.some((kind) => kind === r.kind))
    .filter((r) => r.decision === "parked" || r.decision === "dropped")
    .map((r) => ({
      kind: r.kind as Decision["kind"],
      ref: r.ref,
      mark: r.mark,
      decision: r.decision as Decision["decision"],
      reason: r.reason,
      decidedAt: r.createdAt.toISOString(),
    }));
  return {
    state: "ok",
    list: leftBehind({
      ...found,
      decisions,
      itemIdsOf: (b) => itemIdsOf({ title: b.title, branch: b.name }),
      now: new Date(),
    }),
  };
}

/** A thing left behind, and the project it is on. */
export type LeftOnProject = LeftThing & { projectId: string; project: string; tab: string };
export type LeftEverywhere = {
  /** Still to be decided, on every project, oldest first. */
  open: LeftOnProject[];
  /** Projects whose branches could not be read: said, never counted as "nothing". */
  unread: string[];
};

/** Projects read at the same time: every read asks the same mirror. */
const TOGETHER = 3;

/** One list across all of an account's own projects. */
export async function loadLeftEverywhere(userId: string): Promise<LeftEverywhere> {
  const seen = new Set<string>();
  const projects = (await getUserProjects(userId)).flatMap((p) => {
    const repoPath = githubRepoPath(p.gitUrl);
    // Two projects on one repository are one list of branches.
    if (!repoPath || !p.entityProjectId || seen.has(repoPath)) return [];
    seen.add(repoPath);
    return [
      { id: p.entityProjectId, tab: p.name, name: projectTitle(p), gitUrl: p.gitUrl, repoPath },
    ];
  });
  const open: LeftOnProject[] = [];
  const unread: string[] = [];
  const queue = [...projects];
  const work = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const { id, tab, name, gitUrl, repoPath } = p;
      const read = await loadLeftBehind({ userId, gitUrl, repoPath }).catch(() => null);
      if (read?.state === "ok")
        open.push(...read.list.open.map((t) => ({ ...t, projectId: id, project: name, tab })));
      else unread.push(name);
    }
  };
  await Promise.all(Array.from({ length: TOGETHER }, work));
  open.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { open, unread: unread.sort() };
}
