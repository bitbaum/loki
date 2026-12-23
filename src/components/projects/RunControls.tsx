"use client";

import { useCallback, useEffect, useState } from "react";
import { StopButton } from "@/components/control/StopButton";
import { placeInLine, type QueueWait } from "@/lib/queue-wait";
import { SteerBox } from "./SteerBox";

const POLL_MS = 5_000;

type RunFacts = { open?: boolean; waiting?: (QueueWait & { tab: string }) | null };

/** The run this card shows: the one the address names, else the project's latest. */
async function shownRunId(projectId: string, startedAt: string | null): Promise<string | null> {
  const named = new URLSearchParams(window.location.search).get("run");
  if (named) return named;
  const res = await fetch(`/api/projects/${projectId}/watch`, { cache: "no-store" });
  if (!res.ok) return null;
  const run = ((await res.json()) as { run?: { id: string; startedAt: string } | null }).run;
  // A newer run may have begun since this card was drawn; Stop must not hit it.
  return run && run.startedAt === startedAt ? run.id : null;
}

/**
 * Under a run that has not ended: why it waits and its place in line, a box
 * that adds to it before it starts, and Stop. Nothing is shown to a viewer
 * whose account does not own the run (the run route answers 404).
 */
export function RunControls({
  projectId,
  startedAt,
  sessionReady,
}: {
  projectId: string;
  startedAt: string | null;
  /** The page already offers the box that steers the open session. */
  sessionReady: boolean;
}) {
  const [runId, setRunId] = useState<string | null>(null);
  const [facts, setFacts] = useState<RunFacts | null>(null);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let id: string | null = null;
    const pull = async () => {
      try {
        id ??= await shownRunId(projectId, startedAt);
        if (id && !document.hidden) {
          const res = await fetch(`/api/orchestration/runs/${id}`, { cache: "no-store" });
          if (res.status === 404 || gone) return;
          if (res.ok) {
            const next = (await res.json()) as RunFacts;
            if (gone) return;
            setRunId(id);
            setFacts(next);
          }
        }
      } catch {
        // A missed poll changes nothing on screen; the next one asks again.
      }
      if (!gone) timer = setTimeout(() => void pull(), POLL_MS);
    };
    void pull();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [projectId, startedAt]);

  const stopped = useCallback(() => setFacts({ open: false }), []);
  if (!runId || !facts?.open) return null;
  const wait = facts.waiting ?? null;
  const place = placeInLine(wait?.position ?? null);
  const notStarted = wait !== null && wait.position !== null;

  return (
    <div className="space-y-3 border-t border-border-subtle pt-3">
      {wait && (
        <div
          className={wait.late ? "ui-callout-negative" : "ui-callout"}
          role={wait.late ? "alert" : "status"}
          data-wait={wait.code}
        >
          <p className="min-w-0 text-text-secondary">
            {place && <span className="font-medium text-text-primary">{place}. </span>}
            {wait.line}
          </p>
        </div>
      )}
      {notStarted && !sessionReady && <SteerBox tab={wait.tab} waiting />}
      <StopButton runId={runId} label="Stop this run" onStopped={stopped} />
    </div>
  );
}
