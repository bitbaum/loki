"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { useDispatchLiveStatus } from "@/hooks/use-dispatch-live-status";
import { launchWaitView } from "@/lib/launch-wait";
import { projectTitle } from "@/lib/project-display";
import { sessionHref } from "./use-session-link";
import { postJson } from "@/lib/api/fetch";
import { useTerminalInput } from "@/hooks/use-terminal-input";
import type { DispatchLiveView } from "@/lib/dispatch-status";
import { idleProjectFor } from "@/lib/terminal-project-selection";
import { resolveTabAttachment } from "@/lib/terminal-viewport";
import { rememberFleetProject } from "@/lib/fleet-context";
import { isHomeTab } from "@/lib/home-terminal";
import { isShellTab } from "@/lib/shell-session";
import { useHomeFront } from "./use-home-terminal";
import { usePlainShell } from "./use-plain-shell";
import type { useTerminalSource } from "./use-terminal-source";
import { runnerTransport } from "./terminal-transport";
import type { TerminalLiveState } from "./TerminalMobileHeader";

export function useTerminalLiveState(streamKey: string) {
  const [report, setReport] = useState<{ key: string; state: TerminalLiveState }>({
    key: streamKey,
    state: "connecting",
  });
  if (report.key !== streamKey) setReport({ key: streamKey, state: "connecting" });
  const reportState = useCallback(
    (state: TerminalLiveState) => setReport({ key: streamKey, state }),
    [streamKey],
  );
  return [report.key === streamKey ? report.state : "connecting", reportState] as const;
}

export function useTerminalAttachment(
  {
    channel,
    source,
    tabs,
    resolvedInitialTab,
    loading,
    gatedMessage,
    offline,
    context,
  }: ReturnType<typeof useTerminalSource>,
  initialTab: string | null | undefined,
) {
  // Separate user's manual selection from the deep-linked/resolved initial tab.
  // This way, selected automatically updates when resolvedInitialTab changes
  // (e.g., when context loads and maps "loki" → "Bitbaum"), without
  // needing an effect that triggers cascading renders.
  const [userSelection, setUserSelection] = useState<string | null>(null);
  const [launch, setLaunch] = useState<{
    tab: string;
    channel: typeof channel;
    commandId?: string;
  } | null>(null);
  const startLaunch = (tab: string, commandId?: string) => {
    setLaunch({ tab, channel, commandId });
    setUserSelection(tab);
  };
  // Opening /terminal never starts a session (R134 item 6). The home terminal
  // opens only when the person asks for it, or a link names it.
  const homeNamed = [initialTab, resolvedInitialTab, userSelection].some((t) => isHomeTab(t));
  const homeWanted = homeNamed && !gatedMessage && !offline && !loading;
  const front = useHomeFront(channel, homeWanted, tabs, userSelection);
  const { home, homeTab, homePending } = front;
  const selected = userSelection ?? resolvedInitialTab ?? homeTab;
  const plainShell = usePlainShell(channel, tabs, setUserSelection);
  // A ?tab= deep link that matched nothing must not quietly attach to whatever
  // else is running — see resolveTabAttachment for the incident this encodes.
  // But only show the miss UI after we've checked both sources (auto-switch above).
  // Use resolvedInitialTab (already mapped from project to tab) for all matching.
  const selectedLaunch =
    launch && launch.tab === selected && launch.channel === channel ? launch : null;
  const { activeTab, deepLinkMiss: rawDeepLinkMiss } = resolveTabAttachment({
    requestedTab: resolvedInitialTab,
    selected,
    tabs,
    loading,
    launchTab: selectedLaunch?.tab,
  });
  const waitingForLaunch = selectedLaunch && !activeTab ? selectedLaunch : null;
  if (selectedLaunch && activeTab) setLaunch(null);
  const launchStatus = useDispatchLiveStatus(waitingForLaunch?.commandId ?? null, null);
  // Auto-switching is already reflected in `source` and therefore in `tabs`.
  // Do not consult the statically named `otherSourceTabs` here: after a manual
  // source switch that hook can describe the CURRENT source, which suppressed
  // the miss state and left activeTab/transport null. That was the production
  // "Cannot read properties of null (reading 'key')" crash.
  const deepLinkMiss = Boolean(rawDeepLinkMiss && resolvedInitialTab);
  const idleProject = idleProjectFor({
    requested: initialTab,
    activeTab,
    loading,
    gatedMessage,
    shell: source === "shell",
    context,
  });

  // The terminal is one of the four project surfaces, so the tab you are
  // watching IS the fleet's active project — Control, Loki and the project
  // profile follow you here instead of resetting.
  const isShell = isShellTab(activeTab);
  // The home terminal is Claude Code itself, raw: its own keys (Left arrow for
  // its session list, Esc, Enter) must reach it as typed, so it gets no
  // prompt box, no conversation view and no side panel — like a shell.
  const isHome = isHomeTab(activeTab);
  const rawTab = isShell || isHome;
  useEffect(() => {
    if (activeTab && !rawTab) rememberFleetProject(activeTab);
  }, [activeTab, rawTab]);

  const shellHooks = isShell ? plainShell.transportHooks : undefined;
  const transport = useMemo(
    () => (activeTab ? runnerTransport(activeTab, channel, shellHooks) : null),
    [activeTab, channel, shellHooks],
  );
  const sendKey = useTerminalInput(transport);
  const sendReported = useCallback((bytes: string) => sendKey(bytes, true), [sendKey]);
  const cancelLaunch = () => {
    const commandId = launch?.commandId;
    setLaunch(null);
    setUserSelection(null);
    if (commandId) {
      void postJson(`/api/control/commands/${commandId}/cancel`, {}).catch(() => {
        /* the timeout path already told the person; a leftover claim is the runner's */
      });
    }
  };
  return {
    /** The person chose what is on screen; a link did not. */
    picked: userSelection !== null,
    setUserSelection,
    startLaunch,
    cancelLaunch,
    front,
    home,
    homePending,
    plainShell,
    activeTab,
    waitingForLaunch,
    launchStatus,
    deepLinkMiss,
    idleProject,
    isShell,
    isHome,
    rawTab,
    transport,
    sendKey,
    sendReported,
  };
}

export function TerminalLaunchPending({
  launchStatus,
  commandId,
  onBack,
  onRetry,
}: {
  launchStatus: DispatchLiveView | null;
  commandId?: string;
  onBack: () => void;
  onRetry?: () => void;
}) {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const view = launchWaitView({
    elapsedMs: now - startedAt,
    status: launchStatus,
    tabOpen: false,
  });
  const failed = view.kind === "failed";
  const held = launchStatus?.held?.code === "builder-full";
  const holder = launchStatus?.held?.holder ?? null;
  const [freeing, setFreeing] = useState<"no" | "armed" | "closing" | "failed">("no");
  // Closing ends somebody's work, so the first tap only asks.
  const free = async (tab: string) => {
    if (freeing !== "armed") return setFreeing("armed");
    setFreeing("closing");
    const res = await postJson("/api/control/close-tab", { tab, channel: "cloud" }).catch(
      () => null,
    );
    if (!res?.ok) setFreeing("failed");
  };
  useEffect(() => {
    if (!view.cancelUnclaimed || !commandId) return;
    void postJson(`/api/control/commands/${commandId}/cancel`, {}).catch(() => {
      /* the screen already says nothing started */
    });
  }, [view.cancelUnclaimed, commandId]);
  return (
    <div className="ui-empty-page">
      <div className="flex items-center gap-2 text-sm text-text-secondary" role="status">
        {!failed && <Loader2 className="ui-spinner h-5 w-5 shrink-0" aria-hidden="true" />}
        <p>{view.line}</p>
      </div>
      {!failed && holder && (
        <div className="flex flex-col items-center gap-2 text-center">
          <p className="text-sm text-text-secondary">
            {projectTitle({ name: holder.tab })} holds the most: {holder.gb} GB.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link href={sessionHref(holder.tab, "cloud")} className="ui-btn-secondary">
              Look at it
            </Link>
            <button
              type="button"
              className="ui-btn-secondary"
              disabled={freeing === "closing"}
              onClick={() => void free(holder.tab)}
            >
              {freeing === "armed"
                ? "Tap again to close it"
                : freeing === "closing"
                  ? "Closing it"
                  : "Close it and free the memory"}
            </button>
          </div>
          {freeing === "failed" && (
            <p role="alert" className="ui-error-xs">
              It could not be closed. Try again.
            </p>
          )}
        </div>
      )}
      {!failed && commandId && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="ui-btn-secondary" onClick={onBack}>
            Cancel
          </button>
          {held && !holder && (
            <Link href="/compute" className="ui-btn-secondary">
              See what holds the place
            </Link>
          )}
        </div>
      )}
      {failed && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onRetry ? (
            <button type="button" className="ui-btn-primary" onClick={onRetry}>
              Try again
            </button>
          ) : null}
          <button type="button" className="ui-btn-secondary" onClick={onBack}>
            Back to sessions
          </button>
        </div>
      )}
    </div>
  );
}
