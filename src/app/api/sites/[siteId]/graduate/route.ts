/**
 * POST /api/sites/[siteId]/graduate — the site becomes a repository of its
 * own on the owner's GitHub (lib/sites/graduate.ts). Body: { database?: boolean }.
 */
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { getGithubToken } from "@/lib/github-token";
import { isDemoUserId } from "@/lib/demo-guard";
import { graduateSite } from "@/lib/sites/graduate";
import { requireSiteOwner } from "@/lib/sites/owner";

export const maxDuration = 120;

const Body = z.object({ database: z.boolean().default(false) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  if (await isDemoUserId(owned.userId)) return jsonError("The demo cannot make repositories.", 403);
  if (!checkRateLimit(`site-graduate:${owned.userId}`, 5, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("Try again in a little while.", 429, { code: "rate-limited" });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const done = await graduateSite(
    { userId: owned.userId, site: owned.site, database: body.database },
    { token: await getGithubToken(owned.userId) },
  );
  if (!done.ok) return jsonError(done.error, done.status, { code: done.code });
  return jsonOk({ repoUrl: done.repoUrl, commits: done.commits });
}
