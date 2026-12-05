/**
 * POST /api/sites/[siteId]/publish — show a version to the public.
 *
 * `{}` publishes the current preview. `{ n }` publishes version n, which is
 * how Undo works: point back at an earlier version. One pointer moves; no
 * build, no deploy, so the address shows it on the next request.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/api/route-helpers";
import { publishSiteVersion } from "@/db/queries/sites";
import { requireSiteOwner } from "@/lib/sites/owner";
import { sitesBaseDomain } from "@/lib/site-cd";

const Body = z.object({ n: z.number().int().min(1).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  const published = await publishSiteVersion(owned.site.id, body.n);
  if (!published.ok) {
    return NextResponse.json(
      { error: published.reason === "gone" ? "Not found" : `there is no version ${body.n}` },
      { status: published.reason === "gone" ? 404 : 400 },
    );
  }
  return NextResponse.json({
    ok: true,
    published: published.version,
    url: `https://${published.site.slug}.${sitesBaseDomain()}`,
  });
}
