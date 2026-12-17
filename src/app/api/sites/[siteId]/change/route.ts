/**
 * POST /api/sites/[siteId]/change — ask Loki to change the site, in words.
 * Body: { words }. Answers at once; the change is written after the answer
 * (lib/sites/build-run.ts runSiteChange) as one new version, not yet public.
 */
import { after, NextResponse, type NextRequest } from "next/server";
import { FIRST_SITE } from "@/config/first-site";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { startSiteChange } from "@/lib/sites/first-site";
import { requireSiteOwner } from "@/lib/sites/owner";

const Body = z.object({ words: z.string().trim().min(3).max(FIRST_SITE.wordsMax) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  if (!checkRateLimit(`site-change:${owned.userId}`, 30, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("That is many changes in an hour. Try again in a little while.", 429, {
      code: "rate-limited",
    });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const started = await startSiteChange(owned.userId, owned.site, body.words);
  if (!started.ok) return jsonError(started.error, started.status, { code: started.code });
  after(started.run);
  return jsonOk({ buildId: started.buildId }, { status: 202 });
}
