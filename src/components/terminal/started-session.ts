"use client";

import { useSyncExternalStore } from "react";
import { isHomeTab } from "@/lib/home-terminal";

/**
 * The session a person just started on this page.
 *
 * "New session" with Codex showed Claude Code instead (23 Dec 2026). While the
 * Codex tab was not listed (still starting, or it ended at once), the page
 * fell back to the first open tab, and that is usually `loki-home`: Claude
 * Code. A session someone asked for is never answered with the home terminal;
 * until it is listed, home is not offered as something to attach to.
 */
let started: string | null = null;
const listeners = new Set<() => void>();

export function noteStartedSession(tab: string | null): void {
  if (started === tab) return;
  started = tab;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const current = () => started;
const none = () => null;

export function useStartedSession(): string | null {
  return useSyncExternalStore(subscribe, current, none);
}

/** The tabs a page may attach to: without home while the started one is missing. */
export function tabsWithoutHomeStandIn(
  tabs: readonly string[],
  startedTab: string | null,
): string[] {
  const missing =
    startedTab !== null &&
    !isHomeTab(startedTab) &&
    !tabs.some((tab) => tab.toLowerCase() === startedTab.toLowerCase());
  return missing ? tabs.filter((tab) => !isHomeTab(tab)) : [...tabs];
}
