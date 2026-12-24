import { NextRequest, NextResponse } from "next/server";
import { getLiveListing, reportListing } from "@/db/queries/compute-listings";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { MARKET_CLOSED } from "@/lib/compute/market-gate";
import { marketplaceOpen } from "@/lib/compute/marketplace-flags";
import { tellReport } from "@/lib/compute/market-notify";
import { getPersonSessionUserId } from "@/lib/session";

const Body = z.object({ reason: z.string().trim().min(3).max(500) });

/** Tell the site owner that something is wrong with a listing. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in to report this.", 401);
  if (!marketplaceOpen()) return jsonError(MARKET_CLOSED, 403);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const listing = await getLiveListing(id);
  if (!listing) return jsonError("This computer is not on offer any more.", 404);
  const saved = await reportListing(userId, id, body.reason);
  if (saved === "limit") return jsonError("That is enough reports for one day.", 429);
  if (saved === "saved") await tellReport(listing.title, body.reason);
  return jsonOk();
}
