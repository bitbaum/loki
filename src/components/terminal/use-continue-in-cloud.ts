"use client";

import { useCallback, useState } from "react";
import { postJson } from "@/lib/api/fetch";
import { cloudBuilderState } from "@/lib/builder-way-forward";

import type { OffloadAdvice } from "@/lib/machines/offload";

export type ContinueState =
  { state: "idle" } | { state: "moving" } | { state: "failed"; error: string };

export type MoveTarget = {
  channel: "cloud" | "local";
  machineId?: string | null;
  name?: string;
};

/**
 * Move a session from the current computer to another online computer,
 * always-on Hetzner server, or Loki Cloud (lib/continue-in-cloud).
 */
export function useContinueInCloud(
  onMoved: (
    cloudTab: string,
    info: {
      branch: string;
      handoffAsked: boolean;
      targetChannel: "cloud" | "local";
      targetMachineId: string | null;
    },
  ) => void,
) {
  const [status, setStatus] = useState<ContinueState>({ state: "idle" });
  const run = useCallback(
    async (
      tab: string,
      agent?: string | null,
      opts?: {
        targetChannel?: "cloud" | "local";
        targetMachineId?: string | null;
        sourceChannel?: "cloud" | "local";
        sourceMachineId?: string | null;
      },
    ) => {
      setStatus({ state: "moving" });
      try {
        const res = await postJson(
          "/api/control/continue-in-cloud",
          {
            tab,
            ...(agent ? { agent } : {}),
            ...(opts?.targetChannel ? { targetChannel: opts.targetChannel } : {}),
            ...(opts?.targetMachineId ? { targetMachineId: opts.targetMachineId } : {}),
            ...(opts?.sourceChannel ? { sourceChannel: opts.sourceChannel } : {}),
            ...(opts?.sourceMachineId ? { sourceMachineId: opts.sourceMachineId } : {}),
          },
          { signal: AbortSignal.timeout(15_000) },
        );
        const body = (await res.json().catch(() => ({}))) as {
          cloudTab?: string;
          branch?: string;
          handoffAsked?: boolean;
          targetChannel?: "cloud" | "local";
          targetMachineId?: string | null;
          error?: string;
        };
        if (!res.ok || !body.cloudTab) {
          setStatus({ state: "failed", error: body.error ?? "It did not move. Try again." });
          return;
        }
        setStatus({ state: "idle" });
        onMoved(body.cloudTab, {
          branch: body.branch ?? "",
          handoffAsked: !!body.handoffAsked,
          targetChannel: body.targetChannel ?? "cloud",
          targetMachineId: body.targetMachineId ?? null,
        });
      } catch {
        setStatus({ state: "failed", error: "It did not move. Check your connection." });
      }
    },
    [onMoved],
  );
  return { status, run };
}

/** This account's cloud builder is up and offered on this page. */
export function cloudIsUp(
  sources: readonly string[],
  presence: {
    cloudBuilderAllowed: Parameters<typeof cloudBuilderState>[0];
    builderPresence:
      (Parameters<typeof cloudBuilderState>[1] & { local?: boolean | null }) | null | undefined;
  },
): boolean {
  return (
    sources.includes("cloud") &&
    cloudBuilderState(presence.cloudBuilderAllowed, presence.builderPresence) === "online"
  );
}

/**
 * The Terminal's whole "Move work": whether the open session can move to
 * Loki Cloud or another owned computer/always-on server, why the bar should
 * show now (offline, stalled, or low capacity), and the action that opens the
 * destination session once it is queued.
 */
export function useSessionContinue({
  termSource: src,
  setUserSelection: select,
  liveState,
  activeAgentId: agent,
  rawTab,
  activeTab,
  offload = null,
}: {
  termSource: {
    source: string;
    sources: readonly string[];
    setSource: (s: "cloud" | "machine", machineId?: string | null) => void;
    machineId?: string | null;
    presence: Parameters<typeof cloudIsUp>[1];
  };
  setUserSelection: (tab: string) => void;
  liveState: string;
  activeAgentId: string | null;
  /** A person's own screen (shell, home) never moves. */
  rawTab: boolean;
  activeTab: string | null;
  /** Proactive low-capacity offload advice for the currently viewed machine. */
  offload?: OffloadAdvice | null;
}) {
  const tab = rawTab ? null : activeTab;
  const { setSource } = src;
  const openMoved = useCallback(
    (
      movedTab: string,
      info: { targetChannel: "cloud" | "local"; targetMachineId: string | null },
    ) => {
      setSource(info.targetChannel === "cloud" ? "cloud" : "machine", info.targetMachineId);
      select(movedTab);
    },
    [setSource, select],
  );
  const { status, run } = useContinueInCloud(openMoved);
  const cloudReady = cloudIsUp(src.sources, src.presence);
  const target: MoveTarget | null = offload
    ? {
        channel: offload.target.channel,
        machineId: offload.target.machineId,
        name: offload.target.name,
      }
    : src.source === "machine" && cloudReady
      ? { channel: "cloud", machineId: null, name: "Loki Cloud" }
      : null;
  const can = !!tab && target !== null;
  const reason: "offline" | "not-answering" | "low-capacity" | null = !can
    ? null
    : src.source === "machine" && src.presence.builderPresence?.local === false
      ? "offline"
      : liveState === "stalled"
        ? "not-answering"
        : offload
          ? "low-capacity"
          : null;
  const sourceChannel: "cloud" | "local" = src.source === "cloud" ? "cloud" : "local";
  const start =
    can && tab && target
      ? () =>
          void run(tab, agent, {
            targetChannel: target.channel,
            targetMachineId: target.machineId ?? null,
            sourceChannel,
            sourceMachineId: src.machineId ?? null,
          })
      : undefined;
  return {
    start,
    reason,
    offload,
    target,
    status,
    showBar: can && (reason !== null || status.state !== "idle"),
  };
}
