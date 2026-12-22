"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson, throwApiError } from "@/lib/api/fetch";

/**
 * Stop one run (R73). A run that is already working asks once more, in the
 * button itself; one still waiting goes at the first press.
 */
export function CancelRunButton({
  runId,
  what,
  running,
  className = "ui-row-verb max-w-44",
  onCancelled,
}: {
  runId: string;
  /** Names the run for a screen reader. */
  what: string;
  running: boolean;
  className?: string;
  onCancelled?: () => void;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "asking" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  const press = async () => {
    if (running && state === "idle") return setState("asking");
    setState("busy");
    setError(null);
    try {
      const res = await postJson(`/api/orchestration/runs/${runId}/cancel`, {});
      if (!res.ok) await throwApiError(res, "Could not cancel it. Try again.");
      setState("done");
      onCancelled?.();
      router.refresh();
    } catch (e) {
      setState("idle");
      setError(e instanceof Error ? e.message : "Could not cancel it. Try again.");
    }
  };

  const word = { idle: "Cancel", asking: "Stop it?", busy: "Stopping…", done: "Cancelled" }[state];
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={className}
        onClick={() => void press()}
        onBlur={() => setState((s) => (s === "asking" ? "idle" : s))}
        disabled={state === "busy" || state === "done"}
        aria-label={`${word} ${what}`}
      >
        {word}
      </button>
      {error && (
        <span className="ui-error text-xs" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
