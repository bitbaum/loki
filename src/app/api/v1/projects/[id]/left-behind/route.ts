import { NextResponse, type NextRequest } from "next/server";
import { decideLeftBehind, reopenLeftBehind } from "@/db/queries/left-behind-decisions";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { isDemoUserId } from "@/lib/demo-guard";
import { loadLeftBehind, type LeftBehindRead } from "@/lib/left-behind/load";
import { LEFT_KINDS } from "@/lib/left-behind/model";
import { githubRepoPath } from "@/lib/register/repo-records";
import { getSessionUserId } from "@/lib/session";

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
    kind: z.enum(LEFT_KINDS),
    ref: z.string().trim().min(1).max(300),
    mark: z.string().trim().min(1).max(100),
    decision: z.enum(["parked", "dropped", "reopen"]),
    reason: z.string().trim().max(500).optional(),
  })
  // Parked without a reason is how things get forgotten: the reason is the point.
  .refine((b) => b.decision !== "parked" || (b.reason?.length ?? 0) >= 3, {
    message: "Say why it is parked.",
  });

export type LeftBehindResponse = { ok: true } & LeftBehindRead;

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

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  return jsonOk(await loadLeftBehind(ctx));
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
