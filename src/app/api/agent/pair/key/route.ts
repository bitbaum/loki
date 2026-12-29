import { NextRequest, NextResponse } from "next/server";
import { jsonError, readJsonBody, z } from "@/lib/api/route-helpers";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { validateAgentToken } from "@/db/queries/agent-tokens";
import { issueKeyForExistingMachine } from "@/db/queries/machine-pairings";
import { MACHINE_ID_RE } from "@/lib/machines/identity";

const Body = z.object({
  machineId: z.string().regex(MACHINE_ID_RE),
  name: z.string().trim().min(1).max(80).optional(),
});

/**
 * A computer already signed in asks for its machine key, after the person
 * at that computer said yes. The ck_ token is the credential. The key is
 * shown once.
 */
export async function POST(req: NextRequest) {
  if (!checkRateLimit(`pair-key:${getClientIp(req)}`, 20, 10 * 60_000))
    return jsonError("Asked too often. Wait ten minutes.", 429);
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return jsonError("Unauthorized", 401);
  const token = await validateAgentToken(auth.slice(7));
  if (!token) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const issued = await issueKeyForExistingMachine({
    userId: token.userId,
    machineId: body.machineId,
    tokenId: token.id,
    name: body.name ?? "This computer",
  });
  if ("error" in issued) return jsonError(issued.error, 409);
  return NextResponse.json(issued, { headers: { "Cache-Control": "no-store" } });
}
