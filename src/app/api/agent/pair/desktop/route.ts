import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { claimDesktop } from "@/db/queries/machine-pairings";
import { DESKTOP_GRANT_RE, DESKTOP_VERIFIER_RE } from "@/lib/machines/desktop-connect";

const Body = z.object({
  grant: z.string().regex(DESKTOP_GRANT_RE),
  verifier: z.string().regex(DESKTOP_VERIFIER_RE),
});

/**
 * Loki Desktop collects its token and its window's code, once, after its
 * person said yes. Public: the grant and Loki Desktop's own secret are the
 * credential (lib/machines/desktop-connect).
 */
export async function POST(req: NextRequest) {
  if (!checkRateLimit(`pair-desktop:${getClientIp(req)}`, 20, 10 * 60_000))
    return jsonError("Asked too often. Wait ten minutes.", 429);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const added = await claimDesktop(body.grant, body.verifier);
  if (!added) return jsonError("That took too long. Start again in Loki Desktop.", 404);
  return NextResponse.json(added, { headers: { "Cache-Control": "no-store" } });
}
