import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { claimPairing } from "@/db/queries/machine-pairings";

const Body = z.object({ secret: z.string().regex(/^pair_[0-9a-f]{64}$/) });

/**
 * The machine that asked collects its token, once a person said yes. Public:
 * the secret it was given with its code is the credential.
 */
export async function POST(req: NextRequest) {
  if (!checkRateLimit(`pair-claim:${getClientIp(req)}`, 120, 60_000))
    return jsonError("Asked too often. Wait a minute.", 429);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  return NextResponse.json(await claimPairing(body.secret), {
    headers: { "Cache-Control": "no-store" },
  });
}
