"use client";

import { useSyncExternalStore } from "react";
import { SESSION_DISPLAY_TZ, sessionDisplayTimeZone } from "@/lib/session-end";

const subscribe = () => () => {};

/** Zurich on the server; the viewer's zone in the browser. */
export function useSessionTimeZone(): string {
  return useSyncExternalStore(subscribe, sessionDisplayTimeZone, () => SESSION_DISPLAY_TZ);
}
