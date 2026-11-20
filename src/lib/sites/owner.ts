/**
 * The one authorization rule for a data site: the signed-in user owns the
 * project the site belongs to. Every /api/sites route goes through here, so a
 * second rule cannot grow in one route and not another.
 */
import { NextResponse } from "next/server";
import { getSiteWithOwner } from "@/db/queries/sites";
import { isValidUuid } from "@/lib/utils";
import { getSessionUserId } from "@/lib/session";
import type { Site } from "@/db/schema";

export async function requireSiteOwner(
  params: Promise<{ siteId: string }>,
): Promise<{ userId: string; site: Site } | NextResponse> {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { siteId } = await params;
  if (!isValidUuid(siteId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const found = await getSiteWithOwner(siteId);
  // Someone else's site answers exactly like a missing one.
  if (!found || found.ownerId !== userId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return { userId, site: found.site };
}
