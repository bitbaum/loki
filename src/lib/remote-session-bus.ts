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
  cleanup?: ReturnType<typeof setInterval>;
  sessions: Map<string, RemoteSession>;
  pending: Map<string, { toHost: RemoteSignal[]; toViewer: RemoteSignal[] }>;
};

const KEY = `$$${APP_SLUG}_remote_session`;
const g = globalThis as Record<string, unknown>;
if (!g[KEY]) g[KEY] = { sessions: new Map(), pending: new Map() } satisfies Store;
const store = g[KEY] as Store;

/** Stopped sessions are dropped after this, so the map cannot grow without bound. */
const STOPPED_KEEP_MS = 10 * 60_000;
/** Live sessions one account may hold at once. */
export const REMOTE_SESSION_CAP = 8;

export const remoteChannel = (sessionId: string, role: "host" | "viewer") =>
  `remote-session:${sessionId}:${role}`;

function sweep(now = Date.now()): void {
  for (const session of store.sessions.values()) {
    if (!session.stopped && remoteSessionExpired(session, now)) stopRemoteSession(session.id);
    if (session.stopped && now - session.lastBeatAt > STOPPED_KEEP_MS) {
      store.sessions.delete(session.id);
      store.pending.delete(session.id);
    }
  }
}

// Keep idle expiry independent of incoming traffic. Hot paths check only
// their own session, even when other accounts have thousands of sessions.
function scheduleCleanup() {
  if (store.cleanup) return;
  store.cleanup = setInterval(() => {
    sweep();
    if (!store.sessions.size) {
      clearInterval(store.cleanup);
      store.cleanup = undefined;
    }
  }, 5000);
  store.cleanup.unref?.();
}

export function liveSessionCount(ownerUserId: string): number {
  sweep();
  return [...store.sessions.values()].filter((s) => s.ownerUserId === ownerUserId && !s.stopped)
    .length;
}

export function createRemoteSession(input: {
  id: string;
  ownerUserId: string;
  machineId: string;
  hostKind: RemoteHostKind;
  permission: RemotePermission;
  viewerMachineId?: string | null;
  viewerBrowser?: string | null;
}): RemoteSession {
  scheduleCleanup();
  const now = Date.now();
  const session: RemoteSession = {
    ...input,
    createdAt: now,
    lastBeatAt: now,
    lastHostBeatAt: now,
    hostReady: false,
    stopped: false,
    hostTokenId: null,
    viewerMachineId: input.viewerMachineId ?? null,
    viewerBrowser: input.viewerBrowser ?? null,
  };
  store.sessions.set(session.id, session);
  store.pending.set(session.id, { toHost: [], toViewer: [] });
  return session;
}

export function getRemoteSession(id: string): RemoteSession | null {
  const session = store.sessions.get(id);
  if (!session) return null;
  if (!session.stopped && remoteSessionExpired(session)) stopRemoteSession(id);
  return session;
}

export function listRemoteSessions(ownerUserId: string): RemoteSession[] {
  sweep();
  return [...store.sessions.values()].filter((s) => s.ownerUserId === ownerUserId && !s.stopped);
}

export function beatRemoteSession(
  id: string,
  who: "viewer" | "host" = "viewer",
): RemoteSession | null {
  const s = getRemoteSession(id);
  if (!s || s.stopped) return null;
  const now = Date.now();
  // A desktop host checking in does not keep a session the viewer has left.
  // A browser share is the person's own tab, so its beat counts as the viewer.
  if (who === "viewer" || s.hostKind === "browser") s.lastBeatAt = now;
  else s.lastHostBeatAt = now;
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

/** Switching View to Control asks the computer again on the same session. */
export function setRemoteSessionPermission(
  id: string,
  permission: RemotePermission,
): RemoteSession | null {
  const s = store.sessions.get(id);
  if (!s || s.stopped) return null;
  s.permission = permission;
  s.hostReady = false;
  return s;
}

export function stopRemoteSessionsForMachine(ownerUserId: string, machineId: string): void {
  sweep();
  for (const session of store.sessions.values()) {
    if (session.ownerUserId === ownerUserId && session.machineId === machineId && !session.stopped)
      stopRemoteSession(session.id);
  }
}

export function stopRemoteSessionsForUser(ownerUserId: string): void {
  sweep();
  for (const session of store.sessions.values()) {
    if (session.ownerUserId === ownerUserId && !session.stopped) stopRemoteSession(session.id);
  }
}

export function stopRemoteSession(id: string): RemoteSession | null {
  const s = store.sessions.get(id);
  if (!s) return null;
  if (!s.stopped) {
    s.stopped = true;
    void import("@/db/queries/control-audit-events").then(({ recordControlAuditEvent }) =>
      recordControlAuditEvent({
        userId: s.ownerUserId,
        event: "remote_session",
        source: "remote",
        action: "close",
        meta: { machineId: s.machineId, permission: s.permission, sessionId: s.id },
      }),
    );
    const hangup = { type: "hangup" } satisfies RemoteSignal;
    const bag = store.pending.get(id);
    if (bag) {
      bag.toHost = [hangup];
      bag.toViewer = [hangup];
    }
    sseBus.emit(remoteChannel(id, "host"), hangup);
    sseBus.emit(remoteChannel(id, "viewer"), hangup);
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
  clearInterval(store.cleanup);
  store.cleanup = undefined;
  store.sessions.clear();
  store.pending.clear();
}
