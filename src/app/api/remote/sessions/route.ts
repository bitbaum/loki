/**
 * POST /api/remote/sessions  { machineId, permission, hostKind }
 * GET  /api/remote/sessions  — this account's live sessions
 *
 * Opens a WebRTC session for one machine. Only the owner, signed in as a
 * person. A desktop session asks that computer to start sharing; a browser
 * session is hosted by the tab that created it.
 */
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { authorizeViewerForMachine, personActor } from "@/lib/remote-auth";
import { REMOTE_HOST_KINDS, REMOTE_PERMISSIONS } from "@/lib/remote-session";
import { iceServersForSession } from "@/lib/remote-ice";
import { createRemoteSession, listRemoteSessions } from "@/lib/remote-session-bus";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { getOwnMachine } from "@/db/queries/machines";
import { liveSessionCount, REMOTE_SESSION_CAP } from "@/lib/remote-session-bus";
import { controlOffer } from "@/lib/remote-capability";
import { browserFromUserAgent } from "@/lib/remote-consent-copy";

export const dynamic = "force-dynamic";

const Body = z.object({
  machineId: z.string().trim().min(1).max(120),
  permission: z.enum(REMOTE_PERMISSIONS).default("view"),
  hostKind: z.enum(REMOTE_HOST_KINDS).default("desktop"),
  viewerMachineId: z.string().trim().min(1).max(120).optional(),
});

export async function GET() {
  const actor = await personActor();
  if (!actor.userId || !actor.person) return jsonError("Sign in to watch this computer.", 401);
  return jsonOk({
    sessions: listRemoteSessions(actor.userId).map((s) => ({
      id: s.id,
      machineId: s.machineId,
      hostKind: s.hostKind,
      permission: s.permission,
      hostReady: s.hostReady,
    })),
  });
}

export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;
  const machineId = body.hostKind === "browser" ? "browser" : body.machineId;
  const auth = await authorizeViewerForMachine(machineId);
  if (!auth.ok) return jsonError(auth.error, auth.status);
  const permission = body.hostKind === "browser" ? "view" : body.permission;
  if (body.hostKind === "desktop") {
    const row = await getOwnMachine(auth.userId, machineId);
    if (!row) return jsonError("That computer is not on this account.", 403);
    const offer = controlOffer({ version: row.runnerVersion, screen: row.info?.screen });
    if (offer === "none") return jsonError("This machine has no screen to share.", 409);
    if (offer === "update") return jsonError("Update Loki Desktop", 409);
    if (!row.hostKeyHash)
      return jsonError(
        "On that computer, confirm Pair this machine. Loki then knows it from another sign-in.",
        409,
      );
    const seen = row.lastSeenAt?.getTime() ?? 0;
    if (!seen || Date.now() - seen > 2 * 60_000)
      return Response.json(
        { error: "That computer is offline.", outcome: "offline" },
        { status: 409 },
      );
  }
  if (liveSessionCount(auth.userId) >= REMOTE_SESSION_CAP)
    return jsonError("Too many live sessions. Stop one and try again.", 429);
  const session = createRemoteSession({
    id: randomUUID(),
    ownerUserId: auth.userId,
    machineId,
    hostKind: body.hostKind,
    permission,
    viewerMachineId: body.viewerMachineId ?? null,
    viewerBrowser: browserFromUserAgent(req.headers.get("user-agent") ?? ""),
  });
  if (body.hostKind === "desktop") {
    try {
      await enqueuePendingCommand({
        userId: auth.userId,
        type: "remote_start",
        payload: {
          channel: "local",
          machineId,
          sessionId: session.id,
          permission,
        },
      });
    } catch (error) {
      const { stopRemoteSession } = await import("@/lib/remote-session-bus");
      stopRemoteSession(session.id);
      return jsonError(
        error instanceof Error ? error.message : "The computer could not be asked.",
        502,
      );
    }
  }
  const { recordControlAuditEvent } = await import("@/db/queries/control-audit-events");
  const row = body.hostKind === "desktop" ? await getOwnMachine(auth.userId, machineId) : null;
  const away =
    permission === "control" ? Boolean(row?.allowControlAway) : Boolean(row?.allowViewAway);
  await recordControlAuditEvent({
    userId: auth.userId,
    event: "remote_session",
    source: "remote",
    action: "open",
    meta: { machineId, permission, away },
  });
  return jsonOk({
    session: {
      id: session.id,
      machineId: session.machineId,
      hostKind: session.hostKind,
      permission: session.permission,
    },
    iceServers: iceServersForSession(),
  });
}

/** Signing out ends every live session on this account. */
export async function DELETE() {
  const actor = await personActor();
  if (!actor.userId || !actor.person) return jsonError("Sign in to watch this computer.", 401);
  const { stopRemoteSessionsForUser } = await import("@/lib/remote-session-bus");
  stopRemoteSessionsForUser(actor.userId);
  return jsonOk();
}
