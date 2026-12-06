import { NextRequest, NextResponse } from "next/server";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { confirmWaitlist } from "@/db/queries/waitlist";
import { WaitlistTokenBody } from "@/lib/waitlist";

/**
 * POST /api/waitlist/confirm: the double opt-in. The emailed link opens
 * /waitlist/confirm, whose button posts here, so a mail scanner that fetches
 * the link cannot confirm on the person's behalf. Records the time, once.
 */
export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, WaitlistTokenBody);
  if (body instanceof NextResponse) return body;
  if (!(await confirmWaitlist(body.token))) {
    return jsonError("This link no longer works. Join the waitlist again to get a new one.", 404);
  }
  return jsonOk({ confirmed: true });
}
