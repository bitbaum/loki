/**
 * Who may open or join a remote session. Viewers must be the owner as a
 * person. A desktop host must be the agent token that last reported as
 * that machine. A cookie or an ordinary account token cannot host.
 */
import { headers } from "next/headers";
import { validateAgentToken } from "@/db/queries/agent-tokens";
import { getOwnMachine } from "@/db/queries/machines";
import { getPersonSessionUserId, resolveSessionCaller } from "@/lib/session";
import { hostCredentialOf } from "@/lib/remote-host-credential";
import {
  canOpenRemoteSession,
  canUseRemoteSession,
  type RemoteActor,
  type RemoteSession,
} from "@/lib/remote-session";

export async function personActor(): Promise<RemoteActor> {
  const caller = await resolveSessionCaller();
  const userId = await getPersonSessionUserId();
  return { userId, person: Boolean(userId) && caller?.viaToken !== true };
}

export async function ownerOfMachine(userId: string, machineId: string): Promise<string | null> {
  if (machineId === "browser") return userId;
  const row = await getOwnMachine(userId, machineId);
  return row ? userId : null;
}

export async function authorizeViewerForMachine(machineId: string) {
  const actor = await personActor();
  if (!actor.userId)
    return { ok: false as const, status: 401 as const, error: "Sign in to watch this computer." };
  const owner = await ownerOfMachine(actor.userId, machineId);
  if (!owner)
    return {
      ok: false as const,
      status: 403 as const,
      error: "That computer is not on this account.",
    };
  const verdict = canOpenRemoteSession(actor, owner);
  if (!verdict.ok) return verdict;
  return { ok: true as const, userId: actor.userId, actor };
}

export async function authorizeViewerForSession(session: RemoteSession) {
  const actor = await personActor();
  return canUseRemoteSession(actor, session);
}

export async function bearerHostToken(): Promise<{
  id: string;
  userId: string;
  label: string;
} | null> {
  const headersList = await headers();
  const authHeader = headersList.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const bearer = authHeader.slice(7);
  if (!bearer.startsWith("ck_")) return null;
  const row = await validateAgentToken(bearer);
  if (!row) return null;
  return { id: row.id, userId: row.userId, label: row.label };
}

export async function machineHeader(): Promise<string | null> {
  const headersList = await headers();
  const raw = headersList.get("x-loki-machine")?.trim() ?? "";
  return raw || null;
}

/** Desktop host: the machine's own runner token, never a cookie or another token. */
export async function authorizeDesktopHost(
  session: RemoteSession,
): Promise<
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; status: 401 | 403 | 410; error: string }
> {
  if (session.stopped) return { ok: false, status: 410, error: "This session has ended." };
  const token = await bearerHostToken();
  if (!token) return { ok: false, status: 401, error: "Only this computer can host." };
  if (token.userId !== session.ownerUserId)
    return { ok: false, status: 403, error: "Only this computer can host." };
  if (token.label === "event-stream")
    return { ok: false, status: 403, error: "Only this computer can host." };
  const machine = await machineHeader();
  if (machine !== session.machineId)
    return { ok: false, status: 403, error: "Only this computer can host." };
  const registered = hostCredentialOf(session.ownerUserId, session.machineId);
  if (!registered || registered !== token.id)
    return { ok: false, status: 403, error: "Only this computer can host." };
  if (session.hostTokenId && session.hostTokenId !== token.id)
    return { ok: false, status: 403, error: "Only this computer can host." };
  return { ok: true, userId: token.userId, tokenId: token.id };
}
