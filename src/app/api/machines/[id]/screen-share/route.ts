/**
 * Revoke the standing screen permission on one paired computer.
 * The computer has to be on. Turning this off does not need a fresh sign-in.
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { getPersonSessionUserId } from "@/lib/session";
import { getOwnMachine } from "@/db/queries/machines";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { listRemoteSessions, stopRemoteSessionsForMachine } from "@/lib/remote-session-bus";

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in as yourself.", 401);
  const machineId = decodeURIComponent((await ctx.params).id);
  const row = await getOwnMachine(userId, machineId);
  if (!row?.hostKeyHash) return jsonError("That computer is not paired.", 404);
  const live = listRemoteSessions(userId).filter((s) => s.machineId === machineId && !s.stopped);
  stopRemoteSessionsForMachine(userId, machineId);
  for (const session of live) {
    await enqueuePendingCommand({
      userId,
      type: "remote_stop",
      payload: { channel: "local", machineId, sessionId: session.id },
    }).catch(() => {});
  }
  try {
    await enqueuePendingCommand({
      userId,
      type: "remote_revoke",
      payload: { channel: "local", machineId },
    });
  } catch (error) {
    return jsonError(
      error instanceof Error ? error.message : "That computer could not be told to stop sharing.",
      502,
    );
  }
  return jsonOk({ revoked: true });
}
