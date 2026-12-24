"use client";

import { useMemo } from "react";
import { noteUnknownCommands } from "@/lib/agents/unknown-commands";
import { usePoll } from "@/hooks/use-poll";
import type { SessionIndexRow } from "@/lib/session-index-load";
import type { TerminalContext } from "@/app/api/terminal/context/route";
import { sourceOfMachine, type TerminalSource } from "@/config/terminal-modes";
import { sessionRowWords } from "@/lib/session-row";
import type { SessionStatus } from "@/lib/terminal-session-status";
import { buildStripTabs, openSessionNames, type TabSession } from "./terminal-strip-tabs";
import { useTabAliases } from "./use-terminal-tab-actions";
import type { TabAliases } from "./terminal-agent";
import type { TabLayout } from "./terminal-tab-order";
import type { TerminalTab } from "./TerminalTabStrip";

const REFRESH_MS = 15_000;
const NONE: SessionIndexRow[] = [];

/**
 * Every session of this account, from the one session index
 * (/api/control/session-index): the tab strip's titles and model, the session
 * list, and the side panel's status all read this one answer.
 */
export function useSessionIndex(): {
  sessions: SessionIndexRow[];
  /** True until the first answer: an empty list before it is not "none". */
  loading: boolean;
  refresh: () => void;
} {
  // usePoll keeps the last answer through a failed read: offline for a moment
  // does not empty the list.
  const { data, loading, refetch } = usePoll<{ sessions?: SessionIndexRow[] }>(
    "/api/control/session-index?limit=200",
    REFRESH_MS,
  );
  const sessions = useMemo(() => (Array.isArray(data?.sessions) ? data.sessions : NONE), [data]);
  return { sessions, loading: loading && !data, refresh: refetch };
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

/** The AI tool Loki started in an open tab; null while nothing names it. */
export function startedToolOf(
  sessions: readonly SessionIndexRow[],
  tab: string | null,
  source: TerminalSource,
): string | null {
  const s = sessionOfTab(sessions, tab, source === "machine" ? "local" : source);
  return s?.liveness === "live_pty" ? s.provider : null;
}

/** Each machine's open sessions by their name, from the tab in lower case. */
export type OpenNames = Partial<Record<TerminalSource, Readonly<Record<string, string>>>>;

function tabSessionsOn(
  sessions: readonly SessionIndexRow[],
  source: TerminalSource,
): Record<string, TabSession> {
  const out: Record<string, TabSession> = {};
  for (const s of sessions) {
    if (s.tab && sourceOfMachine(s.machine) === source) {
      out[s.tab.toLowerCase()] = {
        title: s.title,
        model: s.model,
        state: s.state,
        folder: s.folder,
        branch: s.branch,
        ...(s.liveness === "live_pty" ? { line: sessionRowWords(s).meta } : {}),
      };
    }
  }
  return out;
}

/** What every open session is called, on both machines: the sidebar and the
 *  session list show the same name as the tab and the header (R112). */
export function useOpenNames(
  sessions: readonly SessionIndexRow[],
  tabsBySource: Partial<Record<TerminalSource, readonly string[]>>,
  contextBySource: Partial<Record<TerminalSource, TerminalContext | null | undefined>>,
): OpenNames {
  const cloud = useTabAliases("cloud");
  const local = useTabAliases("local");
  const out: OpenNames = {};
  for (const where of ["cloud", "machine"] as const) {
    out[where] = openSessionNames(
      tabsBySource[where] ?? [],
      contextBySource[where],
      where === "cloud" ? cloud : local,
      tabSessionsOn(sessions, where),
    );
  }
  return out;
}

/**
 * The tab strip for one machine and the attached session's row, from the
 * session index. The index names machines "cloud" / "local" and the page its
 * sources "cloud" / "machine" (sourceOfMachine).
 */
export function useSessionStrip(input: {
  sessions: readonly SessionIndexRow[];
  source: TerminalSource;
  tabs: readonly string[];
  context: TerminalContext | null | undefined;
  activeTab: string | null;
  aliases: TabAliases;
  layout: TabLayout;
  statuses: Readonly<Record<string, SessionStatus>>;
}): { activeSession: SessionIndexRow | null; stripTabs: TerminalTab[] } {
  const { sessions, source, tabs, context, activeTab, aliases, layout, statuses } = input;
  const tabSessions = useMemo(() => tabSessionsOn(sessions, source), [sessions, source]);
  const stripTabs = useMemo(
    () => buildStripTabs(tabs, context, activeTab, aliases, layout, statuses, tabSessions),
    [tabs, activeTab, context, aliases, layout, statuses, tabSessions],
  );
  const activeSession = sessionOfTab(sessions, activeTab, source === "machine" ? "local" : source);
  // Before anything offers a command to it (R62).
  noteUnknownCommands(activeSession?.provider, activeSession?.unknownCommands);
  return { activeSession, stripTabs };
}
