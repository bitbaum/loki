/**
 * GET  /api/remote/sessions/[id]
 * POST /api/remote/sessions/[id]  { stop: true } or { beat: true }
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { authorizeDesktopHost, authorizeViewerForSession, personActor } from "@/lib/remote-auth";
import { remoteSessionExpired, remoteStartStale } from "@/lib/remote-session";
import {
  beatRemoteSession,
  bindHostToken,
  getRemoteSession,
  stopRemoteSession,
} from "@/lib/remote-session-bus";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { iceServersForSession } from "@/lib/remote-ice";

export const dynamic = "force-dynamic";

async function requesterName(userId: string): Promise<string | null> {
  const { getUserById } = await import("@/db/queries/users");
  const user = await getUserById(userId);
  return user?.name?.trim() || user?.email?.split("@")[0] || null;
}

async function friendlyMachineName(userId: string, machineId: string): Promise<string | null> {
  const { listMachines } = await import("@/db/queries/machines");
  const { namesOfMachines } = await import("@/lib/machines/names");
  const rows = await listMachines(userId);
  const named = namesOfMachines(rows).byId[machineId];
  if (named) return named;
  const row = rows.find((item) => item.machineId === machineId);
  return row?.displayName?.trim() || row?.name?.trim() || null;
}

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
  const ageMs = Date.now() - found.session.createdAt;
  const stale = remoteStartStale(ageMs, found.session.hostReady);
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
      // How old the request is, by this server's clock: the computer asked to
      // show its screen judges by this, not by its own clock.
      ageMs,
      allowViewAway: Boolean(row?.allowViewAway),
      allowControlAway: Boolean(row?.allowControlAway),
      machineName: await friendlyMachineName(found.session.ownerUserId, found.session.machineId),
      viewerMachineId: found.session.viewerMachineId,
      viewerPlace: found.session.viewerMachineId
        ? await friendlyMachineName(found.session.ownerUserId, found.session.viewerMachineId)
        : null,
      viewerBrowser: found.session.viewerBrowser,
      sameAccount: true,
      requesterName: await requesterName(found.session.ownerUserId),
    },
    iceServers: iceServersForSession(),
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
    permission?: string;
  };
  if (body.permission === "control" || body.permission === "view") {
    if (!personOk) return jsonError("Only you can change this session.", 403);
    const { setRemoteSessionPermission } = await import("@/lib/remote-session-bus");
    const changed = setRemoteSessionPermission(id, body.permission);
    if (!changed) return jsonError("This session has ended.", 410);
    if (found.session.hostKind === "desktop") {
      try {
        await enqueuePendingCommand({
          userId: found.session.ownerUserId,
          type: "remote_start",
          payload: {
            channel: "local",
            machineId: found.session.machineId,
            sessionId: id,
            permission: body.permission,
          },
        });
      } catch (error) {
        return jsonError(
          error instanceof Error ? error.message : "The computer could not be asked.",
          502,
        );
      }
    }
    return jsonOk({ permission: body.permission });
  }
  if (body.beat === true) {
    const who = body.role === "host" || hostOk ? "host" : "viewer";
    const beaten = beatRemoteSession(id, who);
    if (!beaten) return jsonError("This session has ended.", 410);
    return jsonOk({ beat: true, until: beaten.lastBeatAt });
  }
  if (body.stop !== true) return jsonError("Nothing to do.", 400);
  console.info("[remote]", id, "stop requested", hostOk ? "host" : "viewer");
  stopRemoteSession(id);
  if (found.session.hostKind === "desktop") {
    try {
      await enqueuePendingCommand({
        userId: found.session.ownerUserId,
        type: "remote_stop",
        payload: { channel: "local", machineId: found.session.machineId, sessionId: id },
      });
    } catch (error) {
      return jsonError(
        error instanceof Error ? error.message : "The computer could not be told to stop.",
        502,
      );
    }
  }
  return jsonOk({ stopped: true });
}
