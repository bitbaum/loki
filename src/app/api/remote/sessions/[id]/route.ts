/**
 * GET  /api/remote/sessions/[id]
 * POST /api/remote/sessions/[id]  { stop: true } or { beat: true }
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { authorizeDesktopHost, authorizeViewerForSession, personActor } from "@/lib/remote-auth";
import {
  iceServersFromEnv,
  remoteSessionExpired,
  REMOTE_START_MAX_AGE_MS,
} from "@/lib/remote-session";
import {
  beatRemoteSession,
  bindHostToken,
  getRemoteSession,
  stopRemoteSession,
} from "@/lib/remote-session-bus";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";

export const dynamic = "force-dynamic";

/** Expiry is decided before any other answer. */
async function load(id: string) {
  const session = getRemoteSession(id);
  if (!session) return { error: jsonError("That session is gone.", 404) };
  if (session.stopped || remoteSessionExpired(session)) {
    stopRemoteSession(id);
    return { error: jsonError("This session has ended.", 410) };
  }
  return { session };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const found = await load(id);
  if ("error" in found) return found.error;
  const viewer = await authorizeViewerForSession(found.session);
  if (!viewer.ok) {
    const host = await authorizeDesktopHost(found.session, req);
    if (!host.ok) return jsonError(host.error, host.status);
    bindHostToken(found.session.id, host.tokenId);
  }
  const stale =
    Date.now() - found.session.createdAt > REMOTE_START_MAX_AGE_MS && !found.session.hostReady;
  if (stale) stopRemoteSession(found.session.id);
  const { getOwnMachine } = await import("@/db/queries/machines");
  const row =
    found.session.hostKind === "desktop"
      ? await getOwnMachine(found.session.ownerUserId, found.session.machineId)
      : null;
  return jsonOk({
    session: {
      id: found.session.id,
      machineId: found.session.machineId,
      hostKind: found.session.hostKind,
      permission: found.session.permission,
      hostReady: found.session.hostReady,
      stopped: found.session.stopped || stale,
      createdAt: found.session.createdAt,
      allowViewAway: Boolean(row?.allowViewAway),
      allowControlAway: Boolean(row?.allowControlAway),
    },
    iceServers: iceServersFromEnv(),
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const found = await load(id);
  if ("error" in found) return found.error;
  const actor = await personActor();
  const host =
    found.session.hostKind === "desktop" ? await authorizeDesktopHost(found.session, req) : null;
  const personOk = actor.person && actor.userId === found.session.ownerUserId;
  const hostOk = host?.ok === true;
  if (!personOk && !hostOk)
    return jsonError("Only you can stop this session.", actor.userId || host ? 403 : 401);
  const body = (await req.json().catch(() => ({}))) as {
    stop?: boolean;
    beat?: boolean;
    role?: string;
  };
  if (body.beat === true) {
    const who = body.role === "host" || hostOk ? "host" : "viewer";
    const beaten = beatRemoteSession(id, who);
    if (!beaten) return jsonError("This session has ended.", 410);
    return jsonOk({ beat: true, until: beaten.lastBeatAt });
  }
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
