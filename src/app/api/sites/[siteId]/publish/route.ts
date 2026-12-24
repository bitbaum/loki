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
import { publishSite } from "@/lib/sites/first-site";
import { requireSiteOwner } from "@/lib/sites/owner";
import { publicSiteUrl } from "@/lib/sites/served";

const Body = z.object({ n: z.number().int().min(1).optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  const published = await publishSite(owned.site, body.n);
  if (!published.ok) {
    return NextResponse.json(
      { error: published.error, code: published.code },
      { status: published.status },
    );
  }
  return NextResponse.json({
    ok: true,
    published: published.version,
    url: publicSiteUrl(published.slug),
  });
}
