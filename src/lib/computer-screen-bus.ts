/**
 * The computer screen's fan-out (lib/computer-screen has the why): frames
 * from a runner to every viewer, the last frame for a viewer who just
 * joined, and a viewer count so each machine captures only while watched.
 * Keyed by `(userId, machineId?)` so multi-laptop + Hetzner server setups
 * stream each machine's desktop independently without clobbering each other.
 */
import { APP_SLUG } from "@/config/brand";
import { sseBus } from "@/lib/sse-bus";
import { SCREEN_FRAME_MAX_AGE_MS, type ScreenFrame } from "@/lib/computer-screen";

const slotKey = (userId: string, machineId?: string | null) =>
  machineId ? `${userId}:${machineId}` : userId;

export const screenChannel = (userId: string, machineId?: string | null) =>
  `computer-screen:${slotKey(userId, machineId)}`;

type Store = { last: Map<string, ScreenFrame>; viewers: Map<string, number> };
const KEY = `$$${APP_SLUG}_computer_screen`;
const g = globalThis as Record<string, unknown>;
if (!g[KEY]) g[KEY] = { last: new Map(), viewers: new Map() } satisfies Store;
const store = g[KEY] as Store;

export function emitScreenFrame(
  userId: string,
  frame: ScreenFrame,
  machineId?: string | null,
): void {
  const key = slotKey(userId, machineId);
  store.last.set(key, frame);
  sseBus.emit(screenChannel(userId, machineId), frame);
  // Mirror to the legacy default channel when a machineId is provided so a
  // single-machine viewer with no `?machine=` still receives live frames.
  if (machineId) {
    store.last.set(userId, frame);
    sseBus.emit(screenChannel(userId), frame);
  }
}

/** The last frame, when it is recent enough to stand for the screen. */
export function lastScreenFrame(
  userId: string,
  nowOrMachine?: number | string | null,
  maybeNow?: number,
): ScreenFrame | null {
  const machineId = typeof nowOrMachine === "string" ? nowOrMachine : null;
  const now = typeof nowOrMachine === "number" ? nowOrMachine : (maybeNow ?? Date.now());
  const f = store.last.get(slotKey(userId, machineId));
  return f && now - f.at < SCREEN_FRAME_MAX_AGE_MS ? f : null;
}

/** True when this is the first viewer for that machine (→ screen_start). */
export function addScreenViewer(userId: string, machineId?: string | null): boolean {
  const key = slotKey(userId, machineId);
  const n = (store.viewers.get(key) ?? 0) + 1;
  store.viewers.set(key, n);
  return n === 1;
}

/** True when this was the last viewer for that machine (→ screen_stop). */
export function removeScreenViewer(userId: string, machineId?: string | null): boolean {
  const key = slotKey(userId, machineId);
  const n = (store.viewers.get(key) ?? 1) - 1;
  if (n > 0) {
    store.viewers.set(key, n);
    return false;
  }
  store.viewers.set(key, 0);
  return true;
}
