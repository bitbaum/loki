"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Loader2, Sparkles } from "lucide-react";
import type { MachineCard } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";
import { cn } from "@/lib/utils";

/**
 * What a machine needs, most useful first — WITH direct 1-click actions right
 * beside each warning (move active work to a healthier machine, jump to cleanup,
 * or open the target terminal) instead of passive dead-end text.
 */
export function MachineCare({
  care,
  machine,
}: {
  care: MachineCard["care"];
  machine?: MachineCard;
}) {
  const router = useRouter();
  const [moving, setMoving] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  if (care.length === 0) return null;

  const firstTab = machine?.sessionRows[0]?.tab ?? machine?.sessions[0] ?? null;

  const handleOffload = async (
    key: string,
    targetChannel: "cloud" | "local",
    targetMachineId: string | null | undefined,
  ) => {
    const fallbackHref =
      targetChannel === "cloud"
        ? "/terminal?source=cloud"
        : targetMachineId
          ? `/terminal?source=machine&machine=${encodeURIComponent(targetMachineId)}`
          : "/terminal?source=machine";
    if (!firstTab || !machine) {
      router.push(fallbackHref);
      return;
    }
    setMoving(key);
    setMoveError(null);
    try {
      const res = await postJson("/api/control/continue-in-cloud", {
        tab: firstTab,
        sourceChannel: machine.id,
        ...(machine.computer ? { sourceMachineId: machine.computer } : {}),
        targetChannel,
        ...(targetMachineId ? { targetMachineId } : {}),
      });
      const body = (await res.json().catch(() => ({}))) as { tab?: string; error?: string };
      if (res.ok) {
        const destTab = body.tab ? `&tab=${encodeURIComponent(body.tab)}` : "";
        router.push(`${fallbackHref}${destTab}`);
        return;
      }
      setMoveError(body.error ?? "Could not move that session right now.");
    } catch {
      setMoveError("Could not reach Loki to move that session.");
    } finally {
      setMoving(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <ul className="ui-machine-care" aria-label={C.facts.care}>
        {care.map((c) => {
          const isOffload = c.action === "offload" && c.targetName && c.targetChannel;
          const isClean =
            c.action === "clean" || c.action === "see-space" || c.action === "close-idle";
          const isMorePower = c.action === "more-power";
          const targetHref =
            c.targetChannel === "cloud"
              ? "/terminal?source=cloud"
              : c.targetMachineId
                ? `/terminal?source=machine&machine=${encodeURIComponent(c.targetMachineId)}`
                : "/terminal?source=machine";
          return (
            <li
              key={c.text}
              className={cn(
                "flex flex-wrap items-center justify-between gap-2",
                c.level === "bad" && "ui-machine-care-bad",
              )}
            >
              <span className="min-w-0 flex-1">{c.text}</span>
              {isOffload &&
                (firstTab && machine ? (
                  <button
                    type="button"
                    disabled={moving === c.text}
                    className="ui-btn-primary min-h-11 shrink-0"
                    onClick={() => void handleOffload(c.text, c.targetChannel!, c.targetMachineId)}
                  >
                    {moving === c.text ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                    )}
                    Move {firstTab} to {c.targetName}
                  </button>
                ) : (
                  <Link href={targetHref} className="ui-btn-secondary min-h-11 shrink-0">
                    <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                    Open {c.targetName}
                  </Link>
                ))}
              {isClean && machine?.online && machine.lastCleanup !== undefined && (
                <a href="#machine-cleanup" className="ui-btn-secondary min-h-11 shrink-0">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Clean up
                </a>
              )}
              {isMorePower && (
                <Link href="/compute/more" className="ui-btn-secondary min-h-11 shrink-0">
                  Get more power
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {moveError && (
        <p className="text-sm text-status-negative" role="alert">
          {moveError}
        </p>
      )}
    </div>
  );
}
