/**
 * In-process signalling for remote sessions (lib/remote-session). Same
 * shape as the screen-frame bus: one box, no extra port. A session is
 * keyed by id and always owned by one account.
 */
import { APP_SLUG } from "@/config/brand";
import { sseBus } from "@/lib/sse-bus";
import {
  remoteSessionExpired,
  type RemoteHostKind,
  type RemotePermission,
  type RemoteSession,
  type RemoteSignal,
} from "@/lib/remote-session";

type Store = {
  sessions: Map<string, RemoteSession>;
  pending: Map<string, { toHost: RemoteSignal[]; toViewer: RemoteSignal[] }>;
};

const KEY = `$$${APP_SLUG}_remote_session`;
const g = globalThis as Record<string, unknown>;
if (!g[KEY]) g[KEY] = { sessions: new Map(), pending: new Map() } satisfies Store;
const store = g[KEY] as Store;

export const remoteChannel = (sessionId: string, role: "host" | "viewer") =>
  `remote-session:${sessionId}:${role}`;

function sweep(now = Date.now()): void {
  for (const session of store.sessions.values()) {
    if (!session.stopped && remoteSessionExpired(session, now)) stopRemoteSession(session.id);
  }
}

export function createRemoteSession(input: {
  id: string;
  ownerUserId: string;
  machineId: string;
  hostKind: RemoteHostKind;
  permission: RemotePermission;
}): RemoteSession {
  sweep();
  const now = Date.now();
  const session: RemoteSession = {
    ...input,
    createdAt: now,
    lastBeatAt: now,
    hostReady: false,
    stopped: false,
    hostTokenId: null,
  };
  store.sessions.set(session.id, session);
  store.pending.set(session.id, { toHost: [], toViewer: [] });
  return session;
}

export function getRemoteSession(id: string): RemoteSession | null {
  sweep();
  return store.sessions.get(id) ?? null;
}

export function listRemoteSessions(ownerUserId: string): RemoteSession[] {
  sweep();
  return [...store.sessions.values()].filter((s) => s.ownerUserId === ownerUserId && !s.stopped);
}

export function beatRemoteSession(id: string): RemoteSession | null {
  const s = getRemoteSession(id);
  if (!s || s.stopped) return null;
  s.lastBeatAt = Date.now();
  return s;
}

export function bindHostToken(id: string, tokenId: string): boolean {
  const s = getRemoteSession(id);
  if (!s || s.stopped) return false;
  if (s.hostTokenId && s.hostTokenId !== tokenId) return false;
  s.hostTokenId = tokenId;
  return true;
}

export function markHostReady(id: string): void {
  const s = store.sessions.get(id);
  if (s && !s.stopped) s.hostReady = true;
}

export function stopRemoteSession(id: string): RemoteSession | null {
  const s = store.sessions.get(id);
  if (!s) return null;
  if (!s.stopped) {
    s.stopped = true;
    sseBus.emit(remoteChannel(id, "host"), { type: "hangup" } satisfies RemoteSignal);
    sseBus.emit(remoteChannel(id, "viewer"), { type: "hangup" } satisfies RemoteSignal);
  }
  return s;
}

export function pushSignal(id: string, to: "host" | "viewer", signal: RemoteSignal): void {
  const session = getRemoteSession(id);
  if (!session || session.stopped) return;
  const bag = store.pending.get(id);
  if (bag) {
    const list = to === "host" ? bag.toHost : bag.toViewer;
    list.push(signal);
    if (list.length > 80) list.splice(0, list.length - 80);
  }
  sseBus.emit(remoteChannel(id, to), signal);
}

export function takePending(id: string, role: "host" | "viewer"): RemoteSignal[] {
  const bag = store.pending.get(id);
  if (!bag) return [];
  const list = role === "host" ? bag.toHost : bag.toViewer;
  const out = list.splice(0, list.length);
  return out;
}

/** Test helper: empty the store. */
export function resetRemoteSessions(): void {
  store.sessions.clear();
  store.pending.clear();
}
