"use client";

import { useSyncExternalStore } from "react";
import "@/components/desktop/types"; // declares window.fleetRunner
import { postJson, putJson } from "@/lib/api/fetch";
import { withLocalNames } from "@/components/desk/move-names";
import type { BuilderChannel } from "@/lib/event-stream-types";
import {
  HERE_EVERY_MS,
  TOGETHER_EVERY_MS,
  deviceFrom,
  type DeskDevice,
  type DeskGo,
  type DeskShowing,
  type KeptDraft,
} from "@/lib/desk/rules";

/**
 * This window's place on the person's desk (R25): it says what it shows and
 * hears what the other devices show, the names given to sessions, and the
 * unsent words of the session on screen. One conversation per window, whoever
 * asks; DeskPresence holds it.
 */
type Names = Record<BuilderChannel, Record<string, string>>;
/** The kept words, and the window that wrote them. */
export type HeardDraft = KeptDraft & { by: string | null };
export type DeskState = {
  devices: DeskDevice[];
  /** Null until they were read. */
  names: Names | null;
  /** What is kept for the session on screen, and which session that was. */
  draft: { session: string; kept: HeardDraft | null } | null;
  /** This account has no desk (the shared demo). */
  off: boolean;
};

const DEVICE_KEY = "loki:device-id";
/** A new one each time the page loads: it is a window, not a device. */
const windowId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "";
const EMPTY: DeskState = { devices: [], names: null, draft: null, off: false };

let state: DeskState = EMPTY;
let showing: DeskShowing | null = null;
let onGo: ((go: DeskGo) => void) | null = null;
let timer: number | null = null;
let push: string | null | undefined;
let memoryId: string | null = null;
let beats = 0;
const readers = new Set<() => void>();

export const deskSession = (channel: BuilderChannel, tab: string) => `${channel}:${tab}`;

function set(next: Partial<DeskState>) {
  state = { ...state, ...next };
  for (const tell of readers) tell();
}

/** This browser's own id, made once. Without storage it lasts for the visit. */
export function deskDeviceId(): string {
  try {
    const had = window.localStorage.getItem(DEVICE_KEY);
    if (had) return had;
    const made = crypto.randomUUID();
    window.localStorage.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    return (memoryId ??= crypto.randomUUID());
  }
}

function self() {
  const { width, height } = window.screen;
  const more = (window.screen as Screen & { isExtended?: boolean }).isExtended === true;
  return {
    device: {
      id: deskDeviceId(),
      ...deviceFrom(navigator.userAgent, {
        touchPoints: navigator.maxTouchPoints,
        desktopApp: Boolean(window.fleetRunner),
      }),
      ...(push === undefined ? {} : { push }),
    },
    window: {
      id: windowId,
      showing,
      visible: document.visibilityState === "visible",
      screen: width > 0 && height > 0 ? { width, height, more } : null,
    },
  };
}

async function beat() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  const mine = ++beats;
  const asked = showing;
  try {
    const res = await postJson("/api/v1/desk", self());
    if (res.status === 403) set({ off: true });
    if (res.ok && mine === beats) {
      const body = (await res.json()) as {
        devices: DeskDevice[];
        names: Names;
        go: DeskGo | null;
        draft: HeardDraft | null;
      };
      set({
        devices: body.devices,
        names: withLocalNames(body.names),
        draft: asked
          ? {
              session: deskSession(asked.source === "machine" ? "local" : "cloud", asked.tab),
              kept: body.draft,
            }
          : null,
      });
      if (body.go) onGo?.(body.go);
    }
  } catch {
    // Offline: what was heard last stays, and the next word tries again.
  }
  if (mine === beats) schedule();
}

function schedule() {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  if (!onGo || state.off) return;
  // A hidden page speaks once a minute, which is all a browser allows it.
  const together = state.devices.some((d) => !d.here && d.state === "open");
  const wait =
    document.visibilityState !== "visible"
      ? 60_000
      : together && showing
        ? TOGETHER_EVERY_MS
        : HERE_EVERY_MS;
  timer = window.setTimeout(() => void beat(), wait);
}

function leave() {
  const { device, window: own } = self();
  const body = JSON.stringify({ device, window: { ...own, closed: true } });
  navigator.sendBeacon?.("/api/v1/desk", new Blob([body], { type: "application/json" }));
}

/** Start speaking; the returned function stops it. */
export function joinDesk(open: (go: DeskGo) => void): () => void {
  onGo = open;
  const again = () => void beat();
  document.addEventListener("visibilitychange", again);
  window.addEventListener("pageshow", again);
  window.addEventListener("pagehide", leave);
  void beat();
  void readPush().then((endpoint) => {
    push = endpoint;
  });
  return () => {
    onGo = null;
    beats++;
    if (timer !== null) window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", again);
    window.removeEventListener("pageshow", again);
    window.removeEventListener("pagehide", leave);
  };
}

/** This browser's push address, when it takes notifications. Never asks for them. */
async function readPush(): Promise<string | null> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    return (await reg?.pushManager?.getSubscription())?.endpoint ?? null;
  } catch {
    return null;
  }
}

/** The Terminal says which session is on screen; null when none is. */
export function showOnDesk(next: DeskShowing | null): void {
  const moved = showing?.tab !== next?.tab || showing?.source !== next?.source;
  if (!moved && showing?.view === next?.view && showing?.title === next?.title) return;
  showing = next;
  if (moved && onGo) void beat();
}

/** Which of this device's windows this is. */
export const deskWindowId = () => windowId;

function subscribe(tell: () => void) {
  readers.add(tell);
  return () => {
    readers.delete(tell);
  };
}

export function useDesk(): DeskState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
}

/** Name a session on every device; null gives it back its own name. */
export async function nameOnDesk(
  channel: BuilderChannel,
  tab: string,
  name: string | null,
): Promise<boolean> {
  const before = state.names;
  const names = { ...(before ?? { cloud: {}, local: {} }) };
  const own = { ...names[channel] };
  if (name) own[tab] = name;
  else delete own[tab];
  set({ names: { ...names, [channel]: own } });
  const res = await putJson("/api/v1/desk/session", { channel, tab, name }).catch(() => null);
  if (res?.ok) return true;
  set({ names: before });
  return false;
}

export type SentTo = "open" | "notified" | "later";

/** Open a session on another device. Null: it could not be sent. */
export async function sendOnDesk(
  to: string,
  what: DeskShowing,
  toWindow?: string,
): Promise<SentTo | null> {
  const res = await postJson("/api/v1/desk/send", {
    to,
    from: deskDeviceId(),
    showing: what,
    ...(toWindow ? { window: toWindow } : {}),
  }).catch(() => null);
  if (!res?.ok) return null;
  return ((await res.json()) as { reached: SentTo }).reached;
}

/** Something about the devices was changed here: hear it at once. */
export const refreshDesk = () => void beat();
