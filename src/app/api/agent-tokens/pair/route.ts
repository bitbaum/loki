import { NextRequest, NextResponse } from "next/server";
import { getPersonSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { approvePairing, findPairing } from "@/db/queries/machine-pairings";
import { DemoBlockedError } from "@/lib/demo-guard";
import { readPairingCode } from "@/lib/machines/pairing";

export type PairingAnswer = { machineName: string; askedAt: string; added: boolean };

const Body = z.object({
  code: z.string().max(40),
  yes: z.boolean().default(false),
  replaceMachineId: z.string().trim().min(1).max(120).optional(),
});

const UNKNOWN = "Loki does not know this code. Codes work for ten minutes; get a new one there.";

/**
 * A signed-in person types the code a machine shows: first Loki says which
 * machine it is, then `yes` adds it. A person only: a token must not add
 * machines.
 */
export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in as yourself to add a computer.", 401);
  if (!checkRateLimit(`pair-code:${userId}`, 20, 10 * 60_000))
    return jsonError("Too many tries. Wait ten minutes.", 429);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const code = readPairingCode(body.code);
  const found = code && (await findPairing(code));
  if (!code || !found) return jsonError(UNKNOWN, 404);
  if (body.yes) {
    try {
      if (!(await approvePairing(code, userId, body.replaceMachineId)))
        return jsonError(UNKNOWN, 404);
    } catch (e) {
      if (e instanceof DemoBlockedError) return jsonError(e.message, 403);
      throw e;
    }
  }
  const answer: PairingAnswer = {
    machineName: found.machineName,
    askedAt: found.createdAt.toISOString(),
    added: body.yes,
  };
  return jsonOk(answer);
}
