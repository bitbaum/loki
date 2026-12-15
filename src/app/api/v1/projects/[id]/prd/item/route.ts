import { NextResponse, type NextRequest } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import {
  addPrdItemRevision,
  listPrdItemRevisions,
  undoPrdItemRevision,
} from "@/db/queries/prd-item-revisions";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { isDemoUserId } from "@/lib/demo-guard";
import { callGroqText } from "@/lib/groq";
import { loadPrdPage } from "@/lib/prd/load";
import {
  ITEM_COMMENT_MAX,
  ITEM_REVISE_SYSTEM,
  parseItemRevision,
  reviseItemUser,
  withItemChanges,
} from "@/lib/prd/revise-item";
import { checkRateLimit } from "@/lib/rate-limit";
import { githubRepoPath } from "@/lib/register/repo-records";
import { getSessionUserId } from "@/lib/session";

/**
 * /api/v1/projects/:id/prd/item — change one PRD item by commenting on it.
 *
 * POST   {slug,item,comment}  the item reworded, kept at once.
 * DELETE {slug,item}          undo the newest change to that item.
 *
 * Auth: the browser's cookie session; the project is read as this account. A
 * change is this account's own layer over PRD.md and never writes to the
 * repository; it reaches the file when the item is built. Only someone who
 * can change the project may use it.
 */
const SLUG = z.string().regex(/^[\w.-]{1,80}$/);
const ITEM = z.string().regex(/^[A-Z]{1,3}\d{1,4}(\.\d{1,3})?[a-z]?$/);
const CommentBody = z.object({
  slug: SLUG,
  item: ITEM,
  comment: z.string().trim().min(2).max(ITEM_COMMENT_MAX),
});
const UndoBody = z.object({ slug: SLUG, item: ITEM });
const COMMENTS_PER_HOUR = 40;

async function open(params: Promise<{ id: string }>, slug: string) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });
  if (dossier.readonly || (await isDemoUserId(userId)))
    return jsonError("You can read this PRD, not change it.", 403, { code: "readonly" });
  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;
  const repoPath = gitUrl ? githubRepoPath(gitUrl) : null;
  if (!repoPath) return jsonError("Not found", 404, { code: "not-found" });
  return { where: { userId, repoPath, slug }, gitUrl };
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, CommentBody);
  if (body instanceof NextResponse) return body;
  const ctx = await open(params, body.slug);
  if (ctx instanceof NextResponse) return ctx;

  const prd = await loadPrdPage({ gitUrl: ctx.gitUrl, slug: body.slug });
  if (prd.state !== "ready") return jsonError("Not found", 404, { code: "not-found" });
  const kept = await listPrdItemRevisions(ctx.where);
  const items = withItemChanges(
    prd.data.phases.flatMap((p) => p.items),
    kept.map((k) => ({ ...k, itemId: k.itemId })),
  );
  const was = items.find((i) => i.id === body.item);
  if (!was) return jsonError("Not found", 404, { code: "not-found" });

  if (!checkRateLimit(`prd-item:${ctx.where.userId}`, COMMENTS_PER_HOUR, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("That is many comments in an hour. Try again in a little while.", 429, {
      code: "rate-limited",
    });

  let answer: string;
  try {
    answer = await callGroqText(reviseItemUser(was, body.comment), {
      feature: "prd-item-revise",
      systemPrompt: ITEM_REVISE_SYSTEM,
      maxTokens: 2000,
      temperature: 0.2,
      timeoutMs: 30_000,
    });
  } catch {
    return jsonError("No AI answered just now. Your comment is not lost: send it again.", 503, {
      code: "no-model",
    });
  }
  const next = parseItemRevision(answer);
  if (!next)
    return jsonError("The change could not be read. Try saying it another way.", 422, {
      code: "unusable-answer",
    });
  if (next.title === was.title && next.body === (was.body ?? ""))
    return jsonOk({ title: was.title, body: was.body, kept: false });

  await addPrdItemRevision({ ...ctx.where, itemId: was.id, comment: body.comment, ...next });
  return jsonOk({ ...next, kept: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, UndoBody);
  if (body instanceof NextResponse) return body;
  const ctx = await open(params, body.slug);
  if (ctx instanceof NextResponse) return ctx;
  const undone = await undoPrdItemRevision({ ...ctx.where, itemId: body.item });
  return jsonOk({ undone });
}
