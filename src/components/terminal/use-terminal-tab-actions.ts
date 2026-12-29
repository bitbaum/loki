"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/api/fetch";
import { localNamesKey } from "@/components/desk/move-names";
import { nameOnDesk, useDesk } from "@/hooks/use-desk";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { isShellTab } from "@/lib/shell-session";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { parseTabAliases, withTabAlias, type TabAliases } from "./terminal-agent";
import { EMPTY_LAYOUT, parseTabLayout, type TabLayout } from "./terminal-tab-order";

/**
 * What the operator can DO to the tab strip: name a session, close one, start
 * another — plus the one error line those actions (and the agent switcher) share.
 *
 * Tab names are the operator's to choose while the session id never changes, so
 * they are kept per builder: "docs" on this computer is not renamed on the cloud
 * one. They are kept on the account, so a phone shows the same ones. A failed
 * action used to vanish (`catch {}`), which made a dead control and a working
 * one look identical; the error is held here so it can be shown.
 */
/** The names a person gave this builder's tabs, the same on every device. What
 *  this browser remembers is shown until the account's have been read. */
export function useTabAliases(channel: BuilderChannel): TabAliases {
  const [remembered] = useLocalStorageState<TabAliases>(
    localNamesKey(channel),
    NO_ALIASES,
    (v) => JSON.stringify(v),
    parseTabAliases,
  );
  return useDesk().names?.[channel] ?? remembered;
}
const NO_ALIASES: TabAliases = {};

export function useTerminalTabActions(
  channel: BuilderChannel,
  tabCount: number,
  /** The attached session, for the agent switcher. `dir` is its project
   *  directory: without one Loki cannot know where to relaunch the agent. */
  active: { tab: string | null; dir: string | null; activeAgentId: string | null },
) {
  const { tab: activeTab, dir: activeDir, activeAgentId } = active;
  const aliases = useTabAliases(channel);
  // Order, pins and grouping: a view preference, kept per builder like names.
  const [layout, setLayout] = useLocalStorageState<TabLayout>(
    `loki:terminal-tab-layout:${channel}`,
    EMPTY_LAYOUT,
    (v) => JSON.stringify(v),
    parseTabLayout,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [launchOpen, setLaunchOpen] = useState(false);

  const rename = useCallback(
    (tab: string, name: string, original: string) => {
      const next = withTabAlias({}, tab, name, original)[tab] ?? null;
      setActionError(null);
      void nameOnDesk(channel, tab, next).then((kept) => {
        if (!kept) setActionError("The name was not kept. Check your connection and try again.");
      });
    },
    [channel],
  );

  const [switchingAgent, setSwitchingAgent] = useState(false);
  const switchAgent = useCallback(
    async (agentId: string) => {
      if (!activeTab || !activeDir) return;
      setSwitchingAgent(true);
      setActionError(null);
      try {
        await postJson("/api/control/switch-agent", {
          tab: activeTab,
          dir: activeDir,
          toAgent: agentId,
          channel,
          ...(activeAgentId ? { fromAgent: activeAgentId } : {}),
        });
      } catch (e) {
        setActionError(e instanceof Error ? e.message : "Could not switch the agent");
      } finally {
        setSwitchingAgent(false);
      }
    },
    [activeTab, activeDir, activeAgentId, channel],
  );

  const closeTab = useCallback(
    async (tab: string) => {
      setActionError(null);
      try {
        // A plain shell ends through its own audited, operator-only route.
        await postJson(isShellTab(tab) ? "/api/shell/close" : "/api/control/close-tab", {
          tab,
          channel,
        });
      } catch (e) {
        setActionError(e instanceof Error ? e.message : `Could not close “${tab}”`);
      }
    },
    [channel],
  );

  // A new session appearing is the launcher's answer; get it out of the way.
  const lastTabCount = useRef(tabCount);
  useEffect(() => {
    if (tabCount > lastTabCount.current) setLaunchOpen(false);
    lastTabCount.current = tabCount;
  }, [tabCount]);

  return {
    aliases,
    layout,
    setLayout,
    rename,
    closeTab,
    actionError,
    switchingAgent,
    switchAgent,
    launchOpen,
    setLaunchOpen,
  };
}
