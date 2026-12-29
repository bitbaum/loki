/**
 * GET  /api/remote/sessions/[id]
 * POST /api/remote/sessions/[id]  { stop: true }
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { authorizeViewerForSession, hostUserId, personActor } from "@/lib/remote-auth";
import { iceServersFromEnv } from "@/lib/remote-session";
import { getRemoteSession, stopRemoteSession } from "@/lib/remote-session-bus";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";

export const dynamic = "force-dynamic";

async function load(id: string) {
  const session = getRemoteSession(id);
  if (!session) return { error: jsonError("That session is gone.", 404) };
  return { session };
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const found = await load(id);
  if ("error" in found) return found.error;
  const viewer = await authorizeViewerForSession(found.session);
  if (!viewer.ok) {
    const host = await hostUserId();
    if (host !== found.session.ownerUserId) return jsonError(viewer.error, viewer.status);
  }
  return jsonOk({
    session: {
      id: found.session.id,
      machineId: found.session.machineId,
      hostKind: found.session.hostKind,
      permission: found.session.permission,
      hostReady: found.session.hostReady,
      stopped: found.session.stopped,
    },
    iceServers: iceServersFromEnv(),
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const found = await load(id);
  if ("error" in found) return found.error;
  const actor = await personActor();
  const host = await hostUserId();
  const allowed =
    (actor.person && actor.userId === found.session.ownerUserId) ||
    host === found.session.ownerUserId;
  if (!allowed) return jsonError("Only you can stop this session.", actor.userId ? 403 : 401);
  const body = (await req.json().catch(() => ({}))) as { stop?: boolean };
  if (body.stop !== true) return jsonError("Nothing to do.", 400);
  stopRemoteSession(id);
  if (found.session.hostKind === "desktop") {
    await enqueuePendingCommand({
      userId: found.session.ownerUserId,
      type: "remote_stop",
      payload: { channel: "local", machineId: found.session.machineId, sessionId: id },
    }).catch(() => {});
  }
  return jsonOk({ stopped: true });
}
