/**
 * GET /api/sites/[siteId]/build — everything the watch page shows
 * (lib/sites/birth-data.ts). Polled every second or so while a build runs.
 */
import { NextResponse } from "next/server";
import { loadBirthData } from "@/lib/sites/birth-data";
import { requireSiteOwner } from "@/lib/sites/owner";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  return NextResponse.json(await loadBirthData(owned.site, owned.userId));
}
