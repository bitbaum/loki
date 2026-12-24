"use client";

import { Cloud, Loader2 } from "lucide-react";
import type { useSessionContinue } from "./use-continue-in-cloud";
import { useStatus } from "@/hooks/use-status";
import { UNNAMED_COMPUTER } from "@/lib/machine-name";
import { ownerClock } from "@/lib/status/model";
import { machineTroubleLine } from "@/lib/terminal-machine-words";

/**
 * One line over a session on a person's computer when it stops answering or
 * stops reporting: say which, by the machine's own name, and offer the one
 * way the work keeps going.
 */
export function ContinueInCloudBar({ move }: { move: ReturnType<typeof useSessionContinue> }) {
  const { start: onContinue, status } = move;
  // The machine by its own name, and whether it is on, from the one status
  // model: "offline" is said only of a machine that stopped reporting.
  const status_ = useStatus();
  const reason = move.reason ?? "not-answering";
  if (!move.showBar || !onContinue) return null;
  const moving = status.state === "moving";
  return (
    <div className="ui-term-notice" role="status">
      <Cloud className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-text-primary">
          {machineTroubleLine({
            trouble: reason,
            machine: status_.status?.machines.find((m) => m.channel === "local") ?? null,
            fallbackName: `The ${UNNAMED_COMPUTER.toLowerCase()}`,
            clock: ownerClock,
          })}
        </span>{" "}
        <span className="text-text-secondary">
          {status.state === "failed"
            ? status.error
            : reason === "offline"
              ? "The cloud can go on from what was last pushed. Changes that were not pushed stay on that computer."
              : "The cloud can go on with this work. That computer is asked to push its changes first."}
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
