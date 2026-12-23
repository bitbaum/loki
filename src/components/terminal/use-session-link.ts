"use client";

import { useEffect } from "react";
import type { TerminalSource } from "@/config/terminal-modes";

/** A session's own address: opening it, or a reload, comes back to it. */
export function sessionHref(tab: string, source: TerminalSource): string {
  return `/terminal?${new URLSearchParams({ tab, source })}`;
}

/**
 * Keep the address bar on the session that is on screen, so it can be
 * reloaded, bookmarked or sent (R134, 16:10: the address stayed /terminal).
 * `onWrite` tells the page the change is its own: an address from outside
 * opens the terminal anew, this one must not.
 */
export function useSessionLink(
  tab: string | null,
  source: TerminalSource,
  onWrite: ((href: string) => void) | undefined,
) {
  useEffect(() => {
    if (!onWrite || !tab) return;
    const href = sessionHref(tab, source);
    if (window.location.pathname + window.location.search === href) return;
    onWrite(href);
    window.history.replaceState(null, "", href);
  }, [tab, source, onWrite]);
}
