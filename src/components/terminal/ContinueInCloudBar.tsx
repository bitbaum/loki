"use client";

import { Cloud, Loader2 } from "lucide-react";
import type { useSessionContinue } from "./use-continue-in-cloud";

/**
 * One line over a session on this computer when the computer stops answering
 * or goes offline: say so, and offer the one way the work keeps going.
 */
export function ContinueInCloudBar({ move }: { move: ReturnType<typeof useSessionContinue> }) {
  const { start: onContinue, status } = move;
  const reason = move.reason ?? "not-answering";
  if (!move.showBar || !onContinue) return null;
  const moving = status.state === "moving";
  return (
    <div className="ui-term-notice" role="status">
      <Cloud className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-text-primary">
          {reason === "offline" ? "Your computer is offline." : "Your computer isn't answering."}
        </span>{" "}
        <span className="text-text-secondary">
          {status.state === "failed" ? status.error : "The cloud can carry on with this work."}
        </span>
      </span>
      <button
        type="button"
        className="ui-btn-primary min-h-11 shrink-0"
        onClick={onContinue}
        disabled={moving}
      >
        {moving && <Loader2 className="ui-spinner-sm" aria-hidden="true" />}
        {moving ? "Moving…" : "Continue in the cloud"}
      </button>
    </div>
  );
}
