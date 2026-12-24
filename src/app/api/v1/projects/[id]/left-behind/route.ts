import { NextResponse, type NextRequest } from "next/server";
import {
  decideLeftBehind,
  listLeftBehindDecisions,
  reopenLeftBehind,
} from "@/db/queries/left-behind-decisions";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { listRepoWalkthroughRevisions } from "@/db/queries/walkthrough-revisions";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { isDemoUserId } from "@/lib/demo-guard";
import {
  leftBehind,
  type ChangedPiece,
  type Decision,
  type LeftBehind,
} from "@/lib/left-behind/model";
import { readBranchTips } from "@/lib/left-behind/read";
import { loadPrdPage } from "@/lib/prd/load";
import { readBatchBranch, readBranchCommits, readDefaultBranch } from "@/lib/prd/mirror";
import { itemIdsOf } from "@/lib/prd/status";
import { githubRepoPath } from "@/lib/register/repo-records";
import { getSessionUserId } from "@/lib/session";
import { loadWalkthrough } from "@/lib/walkthrough/load";

/**
 * /api/v1/projects/:id/left-behind — work on this project nobody has touched
 * for 14 days (PRD compute-continuity R941, src/lib/left-behind).
 *
 * GET   the list: open, parked and dropped, oldest first.
 * POST  {kind,ref,mark,decision,reason?}  park it, drop it, or bring it back
 *       ("reopen"). "Continue" is not sent here: it hands the work to an agent
 *       through the same door as every other press, and the thing leaves the
 *       list when it is touched.
 *
 * Auth: the browser's cookie session; the project is read as this account, so
 * one the account is not on answers 404. Decisions are this account's own
 * record. Nothing is written to, or deleted from, the repository. A read-only
 * member may read, not decide.
 */
const Body = z
  .object({
    kind: z.enum(["branch", "piece"]),
    ref: z.string().trim().min(1).max(300),
    mark: z.string().trim().min(1).max(100),
    decision: z.enum(["parked", "dropped", "reopen"]),
    reason: z.string().trim().max(500).optional(),
  })
  // Parked without a reason is how things get forgotten: the reason is the point.
  .refine((b) => b.decision !== "parked" || (b.reason?.length ?? 0) >= 3, {
    message: "Say why it is parked.",
  });

export type LeftBehindResponse =
  { ok: true; state: "ok"; list: LeftBehind } | { ok: true; state: "no-repo" | "unreachable" };

async function open(params: Promise<{ id: string }>) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });
  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;
  return { userId, readonly: dossier.readonly, gitUrl, repoPath: githubRepoPath(gitUrl) };
}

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
        return prd.data.phases.flatMap((ph) =>
          ph.items.map((i) => ({ id: i.id, title: i.title, status: i.status, reason: i.reason })),
        );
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

async function read(ctx: {
  userId: string;
  gitUrl: string | null | undefined;
  repoPath: string | null;
}): Promise<LeftBehindResponse> {
  const { repoPath } = ctx;
  if (!repoPath) return { ok: true, state: "no-repo" };
  const [batch, main] = await Promise.all([readBatchBranch(repoPath), readDefaultBranch(repoPath)]);
  const skip = [batch, main].filter((b): b is string => !!b);
  const branches = await readBranchTips(repoPath, skip);
  if (!branches) return { ok: true, state: "unreachable" };
  const [commits, pieces, rows] = await Promise.all([
    main ? readBranchCommits(repoPath, main) : null,
    changedPieces(ctx.userId, repoPath, ctx.gitUrl),
    listLeftBehindDecisions({ userId: ctx.userId, repoPath }).catch(() => []),
  ]);
  const decisions: Decision[] = rows
    .filter((r) => r.kind === "branch" || r.kind === "piece")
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
    ok: true,
    state: "ok",
    list: leftBehind({
      branches,
      mergedTitles: (commits ?? []).map((c) => c.title),
      pieces,
      decisions,
      itemIdsOf: (b) => itemIdsOf({ title: b.title, branch: b.name }),
      now: new Date(),
    }),
  };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  return NextResponse.json(await read(ctx));
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.readonly || (await isDemoUserId(ctx.userId)))
    return jsonError("You can read this list, not decide on it.", 403, { code: "readonly" });
  if (!ctx.repoPath) return jsonError("Not found", 404, { code: "not-found" });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const thing = {
    userId: ctx.userId,
    repoPath: ctx.repoPath,
    kind: body.kind,
    ref: body.ref,
    mark: body.mark,
  };
  if (body.decision === "reopen") await reopenLeftBehind(thing);
  else await decideLeftBehind({ ...thing, decision: body.decision, reason: body.reason || null });
  return jsonOk({ decided: body.decision });
}
