"use client";

import { useMemo } from "react";
import { usePoll } from "@/hooks/use-poll";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { buildStripTabs, type TabSession } from "./terminal-strip-tabs";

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

/**
 * The strip's tabs for one builder, named from the session index (title,
 * model, state), and the index row of the open session. Moved out of
 * TerminalSurface whole, so the surface stays under its size ratchet.
 */
export function useStripTabs({
  index,
  source,
  tabs,
  context,
  activeTab,
  ta,
  news,
}: {
  index: { sessions: SessionIndexRow[] };
  source: string;
  tabs: readonly string[];
  context: Parameters<typeof buildStripTabs>[1];
  activeTab: string | null;
  ta: {
    aliases: Parameters<typeof buildStripTabs>[3];
    layout: Parameters<typeof buildStripTabs>[4];
  };
  news: { statuses: Parameters<typeof buildStripTabs>[5] };
}) {
  const statuses = news.statuses;
  const tabSessions = useMemo(() => {
    const out: Record<string, TabSession> = {};
    for (const s of index.sessions) {
      if (s.tab && s.machine === source) {
        out[s.tab.toLowerCase()] = { title: s.title, model: s.model, state: s.state };
      }
    }
    return out;
  }, [index.sessions, source]);
  const activeSession = sessionOfTab(index.sessions, activeTab, source);
  const { aliases, layout } = ta;
  const stripTabs = useMemo(
    () => buildStripTabs(tabs, context, activeTab, aliases, layout, statuses, tabSessions),
    [tabs, activeTab, context, aliases, layout, statuses, tabSessions],
  );
  return { stripTabs, activeSession };
}
