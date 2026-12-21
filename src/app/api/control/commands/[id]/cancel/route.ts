import { NextRequest, NextResponse } from "next/server";
import { cancelUnclaimedLaunch } from "@/db/queries/pending-commands";
import { jsonError, jsonOk, readIdParam } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";

// POST /api/control/commands/:id/cancel — drop a launch the runner never
// claimed. The Terminal's opening screen calls this on timeout or Back so
// the command cannot start later as a session nobody is waiting for.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const cancelled = await cancelUnclaimedLaunch(userId, id);
  if (!cancelled) {
    return jsonError("This launch is already with a runner, or is no longer waiting.", 409);
  }
  return jsonOk({ cancelled: true });
}
