import { NextRequest, NextResponse } from "next/server";
import { getPersonSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { grantDesktop } from "@/db/queries/machine-pairings";
import { DemoBlockedError } from "@/lib/demo-guard";
import { CHALLENGE_RE } from "@/lib/machines/desktop-connect";
import { pairingName } from "@/lib/machines/pairing";

const Body = z.object({
  challenge: z.string().regex(CHALLENGE_RE),
  name: z.string().max(200),
  replaceMachineId: z.string().trim().min(1).max(120).optional(),
});

/**
 * "Yes, it's mine": the grant the browser takes back to the Loki Desktop on
 * this computer. A person's own session only: a token must not add machines.
 */
export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in first.", 401);
  if (!checkRateLimit(`add-desktop:${userId}`, 20, 10 * 60_000))
    return jsonError("Too many tries. Wait ten minutes.", 429);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  try {
    if (body.replaceMachineId) {
      const { getOwnMachine } = await import("@/db/queries/machines");
      if (!(await getOwnMachine(userId, body.replaceMachineId)))
        return jsonError("That computer is not on this account.", 403);
    }
    const grant = await grantDesktop(
      body.challenge,
      pairingName(body.name),
      userId,
      body.replaceMachineId,
    );
    if (!grant) return jsonError("This was answered already. Start again in Loki Desktop.", 409);
    return jsonOk({ grant });
  } catch (e) {
    if (e instanceof DemoBlockedError) return jsonError(e.message, 403);
    throw e;
  }
}
