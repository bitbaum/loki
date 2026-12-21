"use client";

import { useEffect, useState } from "react";
import { elapsedLabel } from "@/lib/dispatch-status";
import type { SessionActivity } from "@/lib/session-activity";
import type { TerminalLiveState } from "./TerminalMobileHeader";

export function useSessionActivityLabel(
  activity: SessionActivity | null,
  viewState: TerminalLiveState,
): string | undefined {
  const [now, setNow] = useState(Date.now);
  const startedAt = activity?.startedAt;
  const quietSince = activity?.stalled ? activity.lastActivityAt : null;
  const ticking = Boolean(startedAt || quietSince);
  useEffect(() => {
    if (!ticking) return;
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  if (activity?.stalled) {
    const quiet = quietSince ? elapsedLabel(new Date(quietSince), now) : null;
    return quiet ? `Stalled · quiet for ${quiet}` : "Stalled";
  }
  if (viewState !== "live" || !activity) return undefined;
  if (!startedAt) return "Working";
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1_000));
  const elapsed =
    seconds < 60
      ? `${seconds}s`
      : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return `Working (${elapsed})`;
}

/** One notice per observed stall. The changing timer is outside the live region. */
export function TerminalWorkStatus({
  activity,
  label,
  viewState,
  sendKey,
}: {
  activity: SessionActivity;
  label?: string;
  viewState: TerminalLiveState;
  sendKey: (key: string) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!label) return null;
  if (!activity.stalled)
    return <p className="hidden px-3 text-sm text-text-secondary md:block">{label}</p>;

  const act = async (keys: string) => {
    setBusy(true);
    setError(null);
    try {
      await sendKey(keys);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The session did not receive the action.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-card-shell flex flex-col gap-2 p-3">
      <p className="ui-micro-label" role="status">
        The agent has stopped showing progress.
      </p>
      <p className="text-sm text-text-secondary">{label}</p>
      {activity.lastAction && (
        <p className="text-sm text-text-secondary">Last action {activity.lastAction}</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="ui-btn-secondary"
          disabled={busy || viewState !== "live"}
          onClick={() =>
            void act("Please check the current step and tell me what is blocking it.\r")
          }
        >
          Nudge
        </button>
        <button
          type="button"
          className="ui-btn-secondary"
          disabled={busy || viewState !== "live"}
          onClick={() => void act("\u0003")}
        >
          Cancel the stuck call
        </button>
      </div>
      {error && <p className="ui-error">{error}</p>}
    </div>
  );
}
