"use client";

import { useCallback, useEffect, useState } from "react";
import type { SessionIndexRow } from "@/lib/session-index-load";

const REFRESH_MS = 15_000;

/**
 * Every session of this account, from the one session index
 * (/api/control/session-index): the tab strip's titles and model, the session
 * list, and the side panel's status all read this one answer.
 */
export function useSessionIndex(): { sessions: SessionIndexRow[]; refresh: () => void } {
  const [sessions, setSessions] = useState<SessionIndexRow[]>([]);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/control/session-index?limit=200", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as { sessions?: SessionIndexRow[] };
      if (Array.isArray(body.sessions)) setSessions(body.sessions);
    } catch {
      // Offline for a moment: keep what we have.
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
  return { sessions, refresh: () => void load() };
}

/** The session in a tab on a machine, when the index knows it. */
export function sessionOfTab(
  sessions: readonly SessionIndexRow[],
  tab: string | null,
  machine: string,
): SessionIndexRow | null {
  if (!tab) return null;
  const wanted = tab.toLowerCase();
  return (
    sessions.find((s) => s.tab?.toLowerCase() === wanted && s.machine === machine) ??
    sessions.find((s) => s.tab?.toLowerCase() === wanted) ??
    null
  );
}
