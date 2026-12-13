/**
 * The computer screen's fan-out (lib/computer-screen has the why): frames
 * from the runner to every viewer, the last frame for a viewer who just
 * joined, and a viewer count so the runner captures only while watched.
 * One screen per account: "your computer" is the one Loki Desktop connected.
 */
import { APP_SLUG } from "@/config/brand";
import { sseBus } from "@/lib/sse-bus";
import { SCREEN_FRAME_MAX_AGE_MS, type ScreenFrame } from "@/lib/computer-screen";

export const screenChannel = (userId: string) => `computer-screen:${userId}`;

type Store = { last: Map<string, ScreenFrame>; viewers: Map<string, number> };
const KEY = `$$${APP_SLUG}_computer_screen`;
const g = globalThis as Record<string, unknown>;
if (!g[KEY]) g[KEY] = { last: new Map(), viewers: new Map() } satisfies Store;
const store = g[KEY] as Store;

export function emitScreenFrame(userId: string, frame: ScreenFrame): void {
  store.last.set(userId, frame);
  sseBus.emit(screenChannel(userId), frame);
}

/** The last frame, when it is recent enough to stand for the screen. */
export function lastScreenFrame(userId: string, now = Date.now()): ScreenFrame | null {
  const f = store.last.get(userId);
  return f && now - f.at < SCREEN_FRAME_MAX_AGE_MS ? f : null;
}

/** True when this is the first viewer (→ screen_start). */
export function addScreenViewer(userId: string): boolean {
  const n = (store.viewers.get(userId) ?? 0) + 1;
  store.viewers.set(userId, n);
  return n === 1;
}

/** True when this was the last viewer (→ screen_stop). */
export function removeScreenViewer(userId: string): boolean {
  const n = (store.viewers.get(userId) ?? 1) - 1;
  if (n > 0) {
    store.viewers.set(userId, n);
    return false;
  }
  store.viewers.set(userId, 0);
  return true;
}
