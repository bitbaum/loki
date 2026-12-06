import { NextRequest, NextResponse } from "next/server";
import { jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { leaveWaitlist } from "@/db/queries/waitlist";
import { WaitlistTokenBody } from "@/lib/waitlist";

/**
 * POST /api/waitlist/leave: the delete link in every waitlist mail. Deletes
 * the entry outright. The answer is the same whether there was one: either
 * way, the address is not on the list now.
 */
export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, WaitlistTokenBody);
  if (body instanceof NextResponse) return body;
  await leaveWaitlist(body.token);
  return jsonOk({ deleted: true });
}
