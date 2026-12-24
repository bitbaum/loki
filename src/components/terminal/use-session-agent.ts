"use client";

import { useMemo } from "react";
import type { TerminalContext } from "@/app/api/terminal/context/route";
import { activeAgentFor } from "./terminal-agent";
import { useTerminalView } from "./use-terminal-view";

/**
 * What the attached session is, from the page's context: the roster of agents
 * that can be switched to, the tab's project context, and the agent RUNNING in
 * it — not the one the project prefers (see terminal-agent.ts). The switcher
 * label, the Claude | Terminal toggle and the chat view all hang off this.
 */
export function useSessionAgent(
  context: TerminalContext | null | undefined,
  activeTab: string | null,
  /** Where the session runs, for the browser — a third view of a session
   *  (Chat | Terminal | Browser; lib/bot-browser): offered where the account
   *  builds in the cloud (the server checks again), never inside a shell. */
  browser?: { channel: string; isShell: boolean },
  /** The tool the session index names for it: the one Loki started there. A
   *  tab can hold a second tool's process; that one never names it (R102). */
  provider: string | null = null,
) {
  const browserAvailable = Boolean(browser && browser.channel === "cloud" && !browser.isShell);
  const agents = useMemo(
    () => (context?.agents.agents ?? []).filter((a) => a.switchable),
    [context],
  );
  const tabContext = useMemo(() => {
    const found = context?.tabs.find((t) => t.tab === activeTab) ?? null;
    if (!found || !provider) return found;
    return { ...found, liveAgents: [...new Set([provider, ...found.liveAgents])] };
  }, [context, activeTab, provider]);
  const activeAgentId = activeAgentFor({
    liveAgents: tabContext?.liveAgents ?? [],
    rosterIds: (context?.agents.agents ?? []).map((a) => a.id),
    pref: tabContext?.agentPref,
    fallback: context?.agents.defaultAgent,
  });
  const termView = useTerminalView(activeAgentId, browserAvailable);
  return { agents, tabContext, activeAgentId, termView };
}
