import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { startPairing } from "@/db/queries/machine-pairings";
import { appUrl } from "@/lib/email";
import { PAIRING_MS, PAIRING_POLL_SECONDS, pairingName } from "@/lib/machines/pairing";

const Body = z.object({ name: z.string().max(200), pair: z.boolean().optional() });

/**
 * A machine asks to be added and gets a code to show. Public: it has no
 * account yet. It gives nothing away; only a signed-in person who types the
 * code (/api/agent-tokens/pair) can turn it into a token.
 */
export async function POST(req: NextRequest) {
  if (!checkRateLimit(`pair:${getClientIp(req)}`, 10, 10 * 60_000))
    return jsonError("Too many codes were asked for. Wait ten minutes and try again.", 429);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { code, secret } = await startPairing(pairingName(body.name), body.pair === true);
  return NextResponse.json(
    {
      code,
      secret,
      page: `${appUrl()}/compute?add=code`,
      everySeconds: PAIRING_POLL_SECONDS,
      forSeconds: PAIRING_MS / 1000,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
