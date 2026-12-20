/**
 * POST /api/first-site — Loki writes a site for the signed-in account.
 *
 * Body: { name, words, profile? }. Makes the site (a project and version 1)
 * and answers at once with where to watch it; the writing runs after the
 * answer (lib/sites/build-run.ts), one version per finished piece. Limits and
 * refusals: lib/sites/first-site.ts.
 */
import { after } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { FIRST_SITE } from "@/config/first-site";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { getSessionUserId } from "@/lib/session";
import { startFirstSite } from "@/lib/sites/first-site";

const Body = z.object({
  name: z.string().trim().max(80).default(""),
  words: z.string().trim().min(FIRST_SITE.wordsMin).max(FIRST_SITE.wordsMax),
  fromProject: z.uuid().optional(),
  profile: z.string().trim().max(4000).optional(),
});

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  if (!checkRateLimit(`first-site:${userId}`, 5, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("That is many sites in an hour. Try again in a little while.", 429, {
      code: "rate-limited",
    });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const started = await startFirstSite(userId, {
    name: body.name || body.words.split(/[.!?\n]/)[0].slice(0, 60),
    words: body.words,
    profile: body.profile,
    fromProject: body.fromProject,
  });
  if (!started.ok)
    return jsonError(started.error, started.status, {
      code: started.code,
      ...(started.siteId ? { watchPath: `/sites/${started.siteId}` } : {}),
    });
  after(started.run);
  return jsonOk(
    {
      siteId: started.siteId,
      projectId: started.projectId,
      buildId: started.buildId,
      watchPath: `/sites/${started.siteId}`,
    },
    { status: 201 },
  );
}
