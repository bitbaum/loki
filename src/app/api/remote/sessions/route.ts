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
import {
  iceServersFromEnv,
  REMOTE_DESKTOP_MIN_VERSION,
  REMOTE_HOST_KINDS,
  REMOTE_PERMISSIONS,
} from "@/lib/remote-session";
import { createRemoteSession, listRemoteSessions } from "@/lib/remote-session-bus";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { getOwnMachine } from "@/db/queries/machines";
import { runnerHas } from "@/lib/runner-version";

export const dynamic = "force-dynamic";

const Body = z.object({
  machineId: z.string().trim().min(1).max(120),
  permission: z.enum(REMOTE_PERMISSIONS).default("view"),
  hostKind: z.enum(REMOTE_HOST_KINDS).default("desktop"),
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
    if (row.profile?.form === "server")
      return jsonError("This machine has no screen to share.", 409);
    if (!runnerHas(row.runnerVersion, REMOTE_DESKTOP_MIN_VERSION))
      return jsonError("Update Loki Desktop", 409);
  }
  const session = createRemoteSession({
    id: randomUUID(),
    ownerUserId: auth.userId,
    machineId,
    hostKind: body.hostKind,
    permission,
  });
  if (body.hostKind === "desktop") {
    await enqueuePendingCommand({
      userId: auth.userId,
      type: "remote_start",
      payload: {
        channel: "local",
        machineId,
        sessionId: session.id,
        permission,
      },
    }).catch(() => {});
  }
  return jsonOk({
    session: {
      id: session.id,
      machineId: session.machineId,
      hostKind: session.hostKind,
      permission: session.permission,
    },
    iceServers: iceServersFromEnv(),
  });
}
