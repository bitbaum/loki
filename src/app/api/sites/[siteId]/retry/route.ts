/**
 * POST /api/sites/[siteId]/retry — write a site again whose first build stopped,
 * from the words it was asked for with. No body. Answers at once; the writing
 * runs after the answer, as for a new site (POST /api/first-site), and counts
 * with those towards what an account may start in an hour.
 */
import { after, NextResponse } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { hourlyRefusal, retryFirstSite } from "@/lib/sites/first-site";
import { requireSiteOwner } from "@/lib/sites/owner";

export async function POST(_req: Request, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const tooMany = hourlyRefusal("first-site", owned.userId);
  if (tooMany) return jsonError(tooMany.error, tooMany.status, { code: tooMany.code });
  const started = await retryFirstSite(owned.userId, owned.site);
  if (!started.ok) return jsonError(started.error, started.status, { code: started.code });
  after(started.run);
  return jsonOk({ buildId: started.buildId }, { status: 202 });
}
