"use client";

import { Cloud, Loader2, Server } from "lucide-react";
import type { useSessionContinue } from "./use-continue-in-cloud";
import { useStatus } from "@/hooks/use-status";
import { UNNAMED_COMPUTER } from "@/lib/machine-name";
import { ownerClock } from "@/lib/status/model";
import { machineTroubleLine } from "@/lib/terminal-machine-words";

/**
 * One line over a session when its computer stops answering, stops reporting,
 * or runs low on capacity: say why, and offer a one-tap move to a healthier
 * owned computer, always-on Hetzner server, or Loki Cloud.
 */
export function ContinueInCloudBar({ move }: { move: ReturnType<typeof useSessionContinue> }) {
  const { start: onContinue, status, offload, target } = move;
  const status_ = useStatus();
  const reason = move.reason ?? "not-answering";
  if (!move.showBar || !onContinue) return null;
  const moving = status.state === "moving";
  const targetName = target?.name ?? "Loki Cloud";
  const isServerTarget = target?.channel === "local";
  const Icon = isServerTarget ? Server : Cloud;
  return (
    <div className="ui-term-notice" role="status">
      <Icon className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {reason === "low-capacity" && offload ? (
          <>
            <span className="font-medium text-text-primary">
              {offload.fromName} is tight on capacity ({offload.pressure.detail}).
            </span>{" "}
            <span className="text-text-secondary">
              {status.state === "failed"
                ? status.error
                : `${targetName} has room (${offload.target.reason}) and can take this session.`}
            </span>
          </>
        ) : (
          <>
            <span className="font-medium text-text-primary">
              {machineTroubleLine({
                trouble: reason === "offline" ? "offline" : "not-answering",
                machine: status_.status?.machines.find((m) => m.channel === "local") ?? null,
                fallbackName: `The ${UNNAMED_COMPUTER.toLowerCase()}`,
                clock: ownerClock,
              })}
            </span>{" "}
            <span className="text-text-secondary">
              {status.state === "failed"
                ? status.error
                : reason === "offline"
                  ? `${targetName} can go on from what was last pushed. Changes that were not pushed stay on that computer.`
                  : `${targetName} can go on with this work. That computer is asked to push its changes first.`}
            </span>
          </>
        )}
      </span>
      <button
        type="button"
        className="ui-btn-primary min-h-11 shrink-0"
        onClick={onContinue}
        disabled={moving}
      >
        {moving && <Loader2 className="ui-spinner-sm" aria-hidden="true" />}
        {moving
          ? "Moving…"
          : targetName === "Loki Cloud"
            ? "Continue in the cloud"
            : `Move to ${targetName}`}
      </button>
    </div>
  );
}
