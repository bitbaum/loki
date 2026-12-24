/**
 * POST /api/projects/[id]/folder-site { step } — what the owner decides about
 * a site kept as a folder (PRD compute-continuity R943, R946): put it online,
 * take it back to private, close it, open it again, or say it was sent. The
 * owner's session only: a member, an agent key and the demo are all refused.
 */
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { RATE_LIMIT_WINDOW_SHORT_MS } from "@/lib/constants/time";
import { denyDemoInHandler } from "@/lib/demo-guard";
import { loadFolderSite, takeFolderSiteStep } from "@/lib/previews/site";
import { FOLDER_SITE_STEPS } from "@/lib/previews/standing";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSessionUserId } from "@/lib/session";

const Body = z.object({ step: z.enum(FOLDER_SITE_STEPS) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const demo = await denyDemoInHandler(userId, "dispatch");
  if (demo) return demo;
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (!checkRateLimit(`folder-site:${userId}`, 30, RATE_LIMIT_WINDOW_SHORT_MS))
    return jsonError("Try again in a few minutes.", 429);
  const site = await loadFolderSite(userId, id);
  if (!site) return jsonError("Not found", 404);
  const done = await takeFolderSiteStep(site, body.step);
  return done.ok ? jsonOk({ step: body.step }) : jsonError(done.error, 409);
}
