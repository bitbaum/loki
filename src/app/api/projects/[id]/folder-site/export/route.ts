/**
 * POST /api/projects/[id]/folder-site/export { database?: boolean } — the
 * folder's history goes to a private repository on the owner's own GitHub
 * (lib/previews/export.ts, PRD R945). The owner's session only.
 */
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { denyDemoInHandler } from "@/lib/demo-guard";
import { getGithubTokenState } from "@/lib/github-token";
import { boxDirPathFor } from "@/lib/kickoff/steps";
import { exportFolderSite } from "@/lib/previews/export";
import { loadFolderSite } from "@/lib/previews/site";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSessionUserId } from "@/lib/session";

export const maxDuration = 180;

const Body = z.object({ database: z.boolean().default(false) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const demo = await denyDemoInHandler(userId, "dispatch");
  if (demo) return demo;
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (!checkRateLimit(`folder-site-export:${userId}`, 5, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("Try again in a little while.", 429, { code: "rate-limited" });
  const site = await loadFolderSite(userId, id);
  if (!site) return jsonError("Not found", 404);
  // Their own sign-in or nothing: the studio's token would make the
  // repository on an account that is not theirs.
  const github = await getGithubTokenState(userId);
  const done = await exportFolderSite(site, {
    database: body.database,
    token: github.source === "user" ? github.token : null,
    checkoutDir: await boxDirPathFor(userId, site.name),
  });
  return done.ok
    ? jsonOk({ repoUrl: done.repoUrl })
    : jsonError(done.error, done.status, { code: done.code });
}
