"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import {
  parseKeptList,
  SESSION_LIST_TIMEOUT_MS,
  sessionList,
  sessionListKey,
} from "@/lib/terminal-tabs-fallback";

import { usePoll } from "@/hooks/use-poll";
import { useBuilderPresence, type BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import type { BuilderChannel } from "@/lib/event-stream-types";

export type TerminalTabsState = {
  tabs: string[];
  loading: boolean;
  /** No answer yet, none kept, and the last try failed: the page says it is
   *  retrying rather than that nothing is running. */
  unreachable: boolean;
  /** Set when the account may not use this builder at all. */
  gatedMessage: string | null;
  /** True when this builder is allowed but not currently connected. */
  offline: boolean;
  /**
   * The presence snapshot this hook already polls for `offline`. Returned so a
   * caller that also needs it does not mount a SECOND poller against the same
   * endpoint — TerminalSurface did, and /terminal hit /api/builder/presence
   * twice per interval for one page.
   */
  presence: BuilderPresenceSnapshot;
};

/**
 * Open agent tabs for one builder channel, plus the two states that must never
 * be collapsed into "empty": *gated* (this account cannot use this builder) and
 * *offline* (allowed, but nothing is connected right now). An online-but-idle
 * builder is a fourth, different thing, and reporting it as gated is what made
 * a working fleet look broken.
 */
export function useTerminalTabs(channel: BuilderChannel): TerminalTabsState {
  const { data, loading, error } = usePoll<{
    tabs: string[];
    unavailable?: { code: string; message: string };
  }>(`/api/control/open-tabs?channel=${channel}`, 5000, { timeoutMs: SESSION_LIST_TIMEOUT_MS });
  const presence = useBuilderPresence();
  // The list this browser tab last received, shown while the server is slow
  // (lib/terminal-tabs-fallback). Read through useSyncExternalStore so the
  // server render (nothing kept) and the first client render agree.
  const key = sessionListKey(channel);
  const keptRaw = useSyncExternalStore(
    noSubscribe,
    () => readKept(key),
    () => null,
  );
  const kept = useMemo(() => parseKeptList(keptRaw), [keptRaw]);
  const liveTabs = data?.tabs ?? null;
  useEffect(() => {
    if (!liveTabs) return;
    try {
      window.sessionStorage.setItem(key, JSON.stringify(liveTabs));
    } catch {
      /* full or unavailable: the page still has the live list */
    }
  }, [key, liveTabs]);
  const list = sessionList({ live: liveTabs, cached: kept, loading, error: Boolean(error) });
  const tabs = list.tabs;
  const connected =
    channel === "cloud" ? presence.builderPresence?.cloud : presence.builderPresence?.local;
  // Presence unknown (still loading) is not offline — claiming "Cloud builder
  // offline" while the first poll is in flight made the mode bar look stuck.
  // Live tabs also win: a mis-tagged presence channel must not hide sessions
  // that open-tabs already returned for this builder.
  // An account that may not use the cloud builder is gated, not offline, even
  // when open-tabs has not answered: presence says so on its own.
  const gatedByPresence =
    channel === "cloud" && presence.cloudBuilderAllowed === false && tabs.length === 0
      ? EXECUTOR_COPY.terminal.cloudNotYoursHint
      : null;
  const gatedMessage = data?.unavailable?.message ?? gatedByPresence;
  const offline = connected === false && tabs.length === 0 && !gatedMessage;

  return {
    tabs,
    loading: list.loading,
    unreachable: list.unreachable,
    gatedMessage,
    offline,
    presence,
  };
}

const noSubscribe = () => () => {};

function readKept(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
