/**
 * Who may open or join a remote session. Viewers must be the owner as a
 * person. A desktop host must present the per-machine key issued at pairing.
 * A cookie, or another token on the same account, cannot host.
 */
import { headers } from "next/headers";
import { validateAgentToken } from "@/db/queries/agent-tokens";
import { getOwnMachine, machineHostKeyMatches } from "@/db/queries/machines";
import { getPersonSessionUserId, resolveSessionCaller } from "@/lib/session";
import {
  canOpenRemoteSession,
  canUseRemoteSession,
  type RemoteActor,
  type RemoteSession,
} from "@/lib/remote-session";

/** Test seam: route tests set the signed-in person without a browser cookie. */
let personForTests: RemoteActor | null = null;
export function setPersonActorForTests(actor: RemoteActor | null): void {
  personForTests = actor;
}

export async function personActor(): Promise<RemoteActor> {
  if (personForTests) return personForTests;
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

async function requestHeaders(req?: Request): Promise<Headers> {
  if (req) return req.headers;
  return headers();
}

export async function bearerHostToken(req?: Request): Promise<{
  id: string;
  userId: string;
  label: string;
} | null> {
  const headersList = await requestHeaders(req);
  const authHeader = headersList.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const bearer = authHeader.slice(7);
  if (!bearer.startsWith("ck_")) return null;
  const row = await validateAgentToken(bearer);
  if (!row) return null;
  return { id: row.id, userId: row.userId, label: row.label };
}

export async function machineHeader(req?: Request): Promise<string | null> {
  const headersList = await requestHeaders(req);
  const raw = headersList.get("x-loki-machine")?.trim() ?? "";
  return raw || null;
}

export async function machineKeyHeader(req?: Request): Promise<string | null> {
  const headersList = await requestHeaders(req);
  const raw = headersList.get("x-loki-machine-key")?.trim() ?? "";
  return raw || null;
}

/** The paired computer itself: its key and the token issued with that key. */
export async function authorizeDesktopMachine(
  req: Request,
): Promise<
  | { ok: true; userId: string; machineId: string; tokenId: string }
  | { ok: false; status: 401 | 403; error: string }
> {
  const token = await bearerHostToken(req);
  if (!token) return { ok: false, status: 401, error: "Only this computer can host." };
  if (token.label === "event-stream")
    return { ok: false, status: 403, error: "Only this computer can host." };
  const machineId = await machineHeader(req);
  const key = await machineKeyHeader(req);
  if (!machineId || !key || !(await machineHostKeyMatches(token.userId, machineId, key)))
    return { ok: false, status: 403, error: "Only this computer can host." };
  const row = await getOwnMachine(token.userId, machineId);
  if (!row?.hostKeyHash || (row.hostTokenId && row.hostTokenId !== token.id))
    return { ok: false, status: 403, error: "Only this computer can host." };
  return { ok: true, userId: token.userId, machineId, tokenId: token.id };
}

/** Desktop host: the pairing key of this machine, never a cookie or another token. */
export async function authorizeDesktopHost(
  session: RemoteSession,
  req?: Request,
): Promise<
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; status: 401 | 403 | 410; error: string }
> {
  if (session.stopped) return { ok: false, status: 410, error: "This session has ended." };
  const token = await bearerHostToken(req);
  if (!token) return { ok: false, status: 401, error: "Only this computer can host." };
  if (token.userId !== session.ownerUserId)
    return { ok: false, status: 403, error: "Only this computer can host." };
  if (token.label === "event-stream")
    return { ok: false, status: 403, error: "Only this computer can host." };
  const machine = await machineHeader(req);
  if (machine !== session.machineId)
    return { ok: false, status: 403, error: "Only this computer can host." };
  const key = await machineKeyHeader(req);
  if (!key || !(await machineHostKeyMatches(session.ownerUserId, session.machineId, key)))
    return { ok: false, status: 403, error: "Only this computer can host." };
  const row = await getOwnMachine(session.ownerUserId, session.machineId);
  if (row?.hostTokenId && row.hostTokenId !== token.id)
    return { ok: false, status: 403, error: "Only this computer can host." };
  if (session.hostTokenId && session.hostTokenId !== token.id)
    return { ok: false, status: 403, error: "Only this computer can host." };
  return { ok: true, userId: token.userId, tokenId: token.id };
}
