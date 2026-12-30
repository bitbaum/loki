"use client";

import type { ComponentProps } from "react";
import { MonitorSmartphone } from "lucide-react";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import type { TerminalSource } from "@/config/terminal-modes";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import { cloudBuilderState } from "@/lib/builder-way-forward";
import { EmptyState } from "@/components/ui/empty-state";
import { TerminalNothingOpen } from "./TerminalNothingOpen";
import { TerminalOfflineActions } from "./TerminalOfflineActions";
import { useHideDesktopDownload } from "@/components/desktop/ConnectThisComputer";
import { MACHINES_COPY } from "@/config/machines";

/**
 * The line under an empty terminal. The machine source's offline copy names
 * "here" — the device reading the page — which from a second computer is the
 * wrong computer. An account with the cloud builder is told the way that
 * works from anywhere instead.
 */
function emptyStateHint(input: {
  offline: boolean;
  source: TerminalSource;
  presence: BuilderPresenceSnapshot;
  tabHint: string | null;
}): string {
  const machine = input.source === "machine";
  const copy = {
    emptyHint: machine
      ? EXECUTOR_COPY.terminal.thisComputerEmptyHint
      : EXECUTOR_COPY.terminal.cloudEmptyHint,
    offlineHint: machine
      ? EXECUTOR_COPY.terminal.thisComputerOfflineHint
      : EXECUTOR_COPY.terminal.cloudOfflineHint,
  };
  if (!input.offline) return input.tabHint ?? copy.emptyHint;
  if (input.source !== "machine") {
    // Whose builder is off: this account's own, or none it can see at all.
    if (input.presence.cloudScope === "private")
      return EXECUTOR_COPY.terminal.cloudPrivateOfflineHint;
    if (input.presence.cloudScope === "none") return EXECUTOR_COPY.terminal.cloudNotYoursHint;
    return copy.offlineHint;
  }
  const cloud = cloudBuilderState(
    input.presence.cloudBuilderAllowed,
    input.presence.builderPresence,
  );
  if (cloud === "online") return EXECUTOR_COPY.terminal.thisComputerOfflineCloudHint;
  if (cloud === "offline") return EXECUTOR_COPY.terminal.thisComputerOfflineCloudDownHint;
  return copy.offlineHint;
}

/**
 * No session open on this machine: three honest states, in priority order —
 * gated (this account may not use this builder), offline (allowed, nothing
 * connected), and online but idle (the next step). A deep link with nothing
 * open lists its project first among the Resume rows, so it needs no sentence
 * of its own.
 */
export function TerminalEmpty({
  gatedMessage,
  offline,
  taskWaits = false,
  presence,
  scope,
  nothingOpen,
}: {
  gatedMessage: string | null;
  offline: boolean;
  /** A project was named: its task can be written now and waits for the builder. */
  taskWaits?: boolean;
  presence: BuilderPresenceSnapshot;
  scope: {
    source: TerminalSource;
    sources: TerminalSource[];
    onSourceChange: (source: TerminalSource) => void;
  };
  nothingOpen: Omit<
    ComponentProps<typeof TerminalNothingOpen>,
    "source" | "sources" | "onSourceChange" | "offline"
  >;
}) {
  const insideDesktop = useHideDesktopDownload();
  if (!gatedMessage && (!offline || taskWaits))
    return <TerminalNothingOpen {...scope} {...nothingOpen} offline={offline} />;
  const hint =
    gatedMessage ??
    (insideDesktop && scope.source === "machine"
      ? MACHINES_COPY.computer.connectWhy
      : emptyStateHint({ offline, source: scope.source, presence, tabHint: null }));
  return (
    // Gated or offline: the one sentence that says why, and the way on.
    <EmptyState
      icon={MonitorSmartphone}
      title={hint}
      size="lg"
      action={
        <TerminalOfflineActions
          source={scope.source}
          presence={presence}
          onSwitch={scope.onSourceChange}
        />
      }
    />
  );
}
