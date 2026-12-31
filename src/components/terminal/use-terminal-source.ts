"use client";

import { useState } from "react";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { useFleetProject } from "@/hooks/use-fleet-project";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { resolveTerminalSource } from "@/lib/terminal-deep-link";
import { resolveProjectToTab } from "@/lib/terminal-project-selection";
import { TERMINAL_MODE_STORAGE_KEY, type TerminalSource } from "@/config/terminal-modes";
import type { TerminalContext } from "@/app/api/terminal/context/route";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import { useTerminalStatus } from "./use-terminal-status";
import type { SessionIndexRow } from "@/lib/session-index-load";

export const channelFor = (source: TerminalSource): BuilderChannel =>
  source === "machine" ? "local" : "cloud";

// The stored value once also held an input mode (Type / Prompt / Voice). There
// is one session box now; an old stored `input` is simply ignored.
type TerminalMode = { source: TerminalSource };

const DEFAULT_MODE: TerminalMode = { source: "cloud" };

// Module-level so their identity is stable across renders — useLocalStorageState
// keeps them in effect dependency arrays.
const serializeMode = (mode: TerminalMode) => JSON.stringify(mode);
const deserializeMode = (raw: string): TerminalMode => {
  try {
    const parsed = JSON.parse(raw) as Partial<TerminalMode>;
    return { source: parsed.source ?? DEFAULT_MODE.source };
  } catch {
    return DEFAULT_MODE;
  }
};

/**
 * Which machine the Terminal page is showing, and what is open on it: the
 * source (a click, else an automatic switch to where the linked session runs,
 * else the link, else what was remembered), that builder's tabs and context,
 * and the linked project resolved to its tab there. Moved out of
 * TerminalSurface unchanged.
 */
export function useTerminalSource({
  local,
  initialSource,
  initialTab,
  initialMachineId = null,
  pinSource = false,
}: {
  local: boolean;
  initialSource?: TerminalSource;
  initialTab?: string | null;
  initialMachineId?: string | null;
  pinSource?: boolean;
}) {
  // "shell" — a Loki-owned bash PTY — is only offered where one can
  // actually be provisioned. On the hosted control plane it is absent rather
  // than present-and-broken.
  const sources: TerminalSource[] = local ? ["cloud", "machine", "shell"] : ["cloud", "machine"];

  const [mode, setMode] = useLocalStorageState<TerminalMode>(
    TERMINAL_MODE_STORAGE_KEY,
    DEFAULT_MODE,
    serializeMode,
    deserializeMode,
  );

  const [pickedSource, setPickedSource] = useState<TerminalSource | null>(null);
  const [pickedMachineId, setPickedMachineId] = useState<string | null | undefined>(undefined);
  const machineId = pickedMachineId !== undefined ? pickedMachineId : initialMachineId;

  // Auto-switch preparation: poll both sources to see which has the requested tab
  // A deep link that names a PROJECT can never mean the shell source.
  //
  // The shell is a plain Loki-owned bash PTY with no concept of project tabs —
  // `stripTabs` is not even passed when source === "shell". But the source here
  // fell back to `mode.source`, which is REMEMBERED IN LOCALSTORAGE, so anyone
  // who had once picked Shell got sent to a bash prompt by every "Watch" and
  // "Open terminal" link on Control. Measured 2026-09-13: dispatching to
  // truthseeker-tmp, clicking the "Watch" link on the resulting Queued banner
  // landed on an unrelated bash session showing a week-old panic message. The
  // agent was running the whole time; the page just opened somewhere else.
  //
  // An EXPLICIT ?source=shell is still honoured — that is the reader asking.
  // Only the remembered value is overridden, and only when a project was named.
  const desiredSourceFromUrl = resolveTerminalSource({
    fromUrl: initialSource,
    remembered: mode.source,
    projectRequested: Boolean(initialTab),
    available: sources,
  });
  const primarySource: TerminalSource =
    pickedSource && sources.includes(pickedSource)
      ? pickedSource
      : sources.includes(desiredSourceFromUrl)
        ? desiredSourceFromUrl
        : "cloud";
  const primaryChannel = channelFor(primarySource);

  // The project the operator is looking at, independent of whether a PTY is
  // attached. The empty state needs exactly this: `activeTab` is null there by
  // definition, so anything derived from it silently loses the scope that the
  // tab strip above is still showing.
  const fleetProject = useFleetProject();

  const otherSource: TerminalSource | null =
    primarySource === "machine" && sources.includes("cloud")
      ? "cloud"
      : primarySource === "cloud" && sources.includes("machine")
        ? "machine"
        : null;
  const otherChannel = otherSource ? channelFor(otherSource) : null;
  const status = useTerminalStatus(primaryChannel, otherChannel, machineId);
  const primaryTabs = status.data?.tabs ?? [];
  const otherTabs = status.data?.other?.tabs ?? [];
  const primaryContext = status.data?.context ?? null;
  const otherContext = status.data?.other?.context ?? null;
  const presence: BuilderPresenceSnapshot = status.data?.presence ?? {
    runnerConnected: null,
    runtimeAvailable: false,
    builderPresence: null,
    cloudBuilderAllowed: null,
    cloudScope: null,
  };

  // Resolve initialTab on BOTH sources to determine auto-switch
  const resolvedOnPrimary = resolveProjectToTab(initialTab, primaryContext);
  const resolvedOnOther = resolveProjectToTab(initialTab, otherContext);

  // Auto-switch when: resolved tab not on primary source, but IS on other source
  const shouldUseOtherSource =
    !pinSource &&
    resolvedOnPrimary &&
    !status.loading &&
    !primaryTabs.some((t) => t.toLowerCase() === resolvedOnPrimary.toLowerCase()) &&
    otherSource &&
    !status.loading &&
    otherTabs.some((t) => t.toLowerCase() === (resolvedOnOther ?? "").toLowerCase());

  // Final source decision: user click > auto-switch > deep link > remembered mode
  const source: TerminalSource =
    pickedSource && sources.includes(pickedSource)
      ? pickedSource
      : shouldUseOtherSource
        ? otherSource!
        : primarySource;

  const channel = channelFor(source);
  const tabs = source === primarySource ? primaryTabs : otherTabs;
  const loading = status.loading;
  const unavailable =
    source === primarySource ? status.data?.unavailable : status.data?.other?.unavailable;
  const devices = status.data?.devices ?? [];
  const activeDevice =
    channel === "cloud"
      ? (devices.find((d) => d.channel === "cloud") ?? null)
      : machineId
        ? (devices.find((d) => d.machineId === machineId) ?? null)
        : (devices.find((d) => d.channel === "local" && d.online) ??
          devices.find((d) => d.channel === "local") ??
          null);
  const connected =
    channel === "cloud"
      ? presence.builderPresence?.cloud
      : machineId && activeDevice
        ? activeDevice.online
        : presence.builderPresence?.local;
  const gatedByPresence =
    channel === "cloud" && presence.cloudBuilderAllowed === false && tabs.length === 0
      ? EXECUTOR_COPY.terminal.cloudNotYoursHint
      : null;
  const gatedMessage = unavailable?.message ?? gatedByPresence;
  const offline = connected === false && tabs.length === 0 && !gatedMessage;

  // Use context for the active source
  const context: TerminalContext | null | undefined =
    source === primarySource ? primaryContext : otherContext;

  // Final resolved tab for the active source
  const resolvedInitialTab = resolveProjectToTab(initialTab, context);

  const setSource = (next: TerminalSource, nextMachineId?: string | null) => {
    setPickedSource(next);
    if (next === "cloud") setPickedMachineId(null);
    else if (nextMachineId !== undefined) setPickedMachineId(nextMachineId);
    setMode((m) => ({ ...m, source: next }));
  };

  // Both machines' open tabs, for the wide page's sidebar (it lists every
  // machine at once).
  const tabsBySource: Partial<Record<TerminalSource, readonly string[]>> = {
    [primarySource]: primaryTabs,
    ...(otherSource ? { [otherSource]: otherTabs } : {}),
  };

  const contextBySource: Partial<Record<TerminalSource, TerminalContext | null | undefined>> = {
    [primarySource]: primaryContext,
    ...(otherSource ? { [otherSource]: otherContext } : {}),
  };

  const sessions: SessionIndexRow[] = status.data?.sessions ?? [];

  return {
    tabsBySource,
    contextBySource,
    sources,
    source,
    setSource,
    channel,
    machineId: channel === "cloud" ? null : machineId,
    devices,
    activeDevice,
    tabs,
    loading,
    gatedMessage,
    offline,
    presence,
    context,
    resolvedInitialTab,
    fleetProject,
    sessions,
    refreshSessions: status.refresh,
  };
}
