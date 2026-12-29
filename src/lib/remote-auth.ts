/**
 * Who may open or join a remote session. Viewers must be the owner as a
 * person; the desktop host uses the machine's runner token, which is the
 * same account.
 */
import { getApiUserId, getPersonSessionUserId, resolveSessionCaller } from "@/lib/session";
import { getOwnMachine } from "@/db/queries/machines";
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

/** Desktop host: runner token of the same account. */
export async function hostUserId(): Promise<string | null> {
  return getApiUserId();
}
