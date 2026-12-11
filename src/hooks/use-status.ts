"use client";

import { useSyncExternalStore } from "react";
import { getJson } from "@/lib/api/fetch";
import type { Status } from "@/lib/status/model";
import { createStatusStore, type StatusView } from "@/lib/status/store";

const SERVER_VIEW: StatusView = { status: null, loading: true, error: null, stale: false };

let store: ReturnType<typeof createStatusStore> | null = null;

function statusStore() {
  if (store) return store;
  store = createStatusStore({
    fetchStatus: async () => (await getJson<{ status: Status }>("/api/v1/status")).status,
    now: () => Date.now(),
    visible: () => document.visibilityState === "visible",
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (handle) => window.clearTimeout(handle as number),
  });
  document.addEventListener("visibilitychange", () => store?.visibilityChanged());
  return store;
}

/**
 * The one status hook (redesign PRD R1): machines, AI tools and sessions, the
 * same answer on every screen that shows them, from one request shared by
 * all of them (lib/status/store).
 */
export function useStatus(): StatusView & { refresh: () => void } {
  const view = useSyncExternalStore(
    (listener) => statusStore().subscribe(listener),
    () => statusStore().get(),
    () => SERVER_VIEW,
  );
  return { ...view, refresh: () => statusStore().refresh() };
}
