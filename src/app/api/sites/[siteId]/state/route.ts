/**
 * POST /api/sites/[siteId]/state — take a site off the internet, put it back,
 * or delete it. For a data site this is the whole of "retire": the engine
 * answers 404 and Caddy's ask refuses a certificate for anything not
 * published. Nothing on the box changes.
 *
 * `deleted` keeps every row (versions are history); only the public address
 * is released. `published` needs a published version — the database refuses
 * otherwise, and so does this route, in words.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/api/route-helpers";
import { setSiteState } from "@/db/queries/sites";
import { requireSiteOwner } from "@/lib/sites/owner";

const Body = z.object({ state: z.enum(["published", "offline", "deleted"]) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  if (body.state === "published" && !owned.site.publishedVersionId) {
    return NextResponse.json(
      { error: "nothing has been published yet — publish a version first" },
      { status: 400 },
    );
  }
  if (owned.site.state === "deleted") {
    return NextResponse.json({ error: "this site was deleted" }, { status: 409 });
  }
  const site = await setSiteState(owned.site.id, body.state);
  return NextResponse.json({ ok: true, state: site?.state ?? body.state });
}
