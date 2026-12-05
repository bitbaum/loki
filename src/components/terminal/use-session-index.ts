"use client";

import { useMemo } from "react";
import { usePoll } from "@/hooks/use-poll";
import type { SessionIndexRow } from "@/lib/session-index-load";

const REFRESH_MS = 15_000;
const NONE: SessionIndexRow[] = [];

/**
 * Every session of this account, from the one session index
 * (/api/control/session-index): the tab strip's titles and model, the session
 * list, and the side panel's status all read this one answer.
 */
export function useSessionIndex(): { sessions: SessionIndexRow[]; refresh: () => void } {
  // usePoll keeps the last answer through a failed read: offline for a moment
  // does not empty the list.
  const { data, refetch } = usePoll<{ sessions?: SessionIndexRow[] }>(
    "/api/control/session-index?limit=200",
    REFRESH_MS,
  );
  const sessions = useMemo(() => (Array.isArray(data?.sessions) ? data.sessions : NONE), [data]);
  return { sessions, refresh: refetch };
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
