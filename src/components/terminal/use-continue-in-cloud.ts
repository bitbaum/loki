"use client";

import { useCallback, useState } from "react";
import { postJson } from "@/lib/api/fetch";
import { cloudBuilderState } from "@/lib/builder-way-forward";

export type ContinueState =
  { state: "idle" } | { state: "moving" } | { state: "failed"; error: string };

/**
 * "Continue in the cloud" from the Terminal (lib/continue-in-cloud): asks the
 * app to move a session on this computer to the cloud builder, then hands the
 * cloud session's tab to `onMoved`, which opens it.
 */
export function useContinueInCloud(
  onMoved: (cloudTab: string, info: { branch: string; handoffAsked: boolean }) => void,
) {
  const [status, setStatus] = useState<ContinueState>({ state: "idle" });
  const run = useCallback(
    async (tab: string, agent?: string | null) => {
      setStatus({ state: "moving" });
      try {
        const res = await postJson(
          "/api/control/continue-in-cloud",
          { tab, ...(agent ? { agent } : {}) },
          { signal: AbortSignal.timeout(15_000) },
        );
        const body = (await res.json().catch(() => ({}))) as {
          cloudTab?: string;
          branch?: string;
          handoffAsked?: boolean;
          error?: string;
        };
        if (!res.ok || !body.cloudTab) {
          setStatus({ state: "failed", error: body.error ?? "It did not move. Try again." });
          return;
        }
        setStatus({ state: "idle" });
        onMoved(body.cloudTab, { branch: body.branch ?? "", handoffAsked: !!body.handoffAsked });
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
 * The Terminal's whole "Continue in the cloud": whether the open session can
 * move (a project's session on this computer, cloud builder up), why the bar
 * should show now (this computer offline, or its screen stalled), and the
 * action, which opens the cloud session once it is queued.
 */
export function useSessionContinue({
  termSource: src,
  setUserSelection: select,
  liveState,
  activeAgentId: agent,
  rawTab,
  activeTab,
}: {
  termSource: {
    source: string;
    sources: readonly string[];
    setSource: (s: "cloud") => void;
    presence: Parameters<typeof cloudIsUp>[1];
  };
  setUserSelection: (tab: string) => void;
  liveState: string;
  activeAgentId: string | null;
  /** A person's own screen (shell, home) never moves. */
  rawTab: boolean;
  activeTab: string | null;
}) {
  const tab = rawTab ? null : activeTab;
  const { setSource } = src;
  const openCloud = useCallback(
    (cloudTab: string) => {
      setSource("cloud");
      select(cloudTab);
    },
    [setSource, select],
  );
  const { status, run } = useContinueInCloud(openCloud);
  const can = src.source === "machine" && !!tab && cloudIsUp(src.sources, src.presence);
  const reason: "offline" | "not-answering" | null = !can
    ? null
    : src.presence.builderPresence?.local === false
      ? "offline"
      : liveState === "stalled"
        ? "not-answering"
        : null;
  const start = can && tab ? () => void run(tab, agent) : undefined;
  return { start, reason, status, showBar: can && (reason !== null || status.state !== "idle") };
}
