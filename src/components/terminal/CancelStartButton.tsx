"use client";

import { useState } from "react";
import { postJson, throwApiError } from "@/lib/api/fetch";

/** Take back a start that still waits for a place (R32, R33). One press: no
 *  work has begun, so there is nothing to ask twice about. */
export function CancelStartButton({
  commandId,
  what,
  className,
  onCancelled,
}: {
  commandId: string;
  /** Names it for a screen reader. */
  what: string;
  className: string;
  onCancelled: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const press = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await postJson(`/api/control/commands/${commandId}/cancel`, {});
      if (!res.ok) await throwApiError(res, "Could not cancel it. Try again.");
      onCancelled();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not cancel it. Try again.");
    }
    setBusy(false);
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={className}
        disabled={busy}
        aria-label={`Cancel ${what}`}
        onClick={() => void press()}
      >
        {busy ? "Cancelling…" : "Cancel"}
      </button>
      {error && (
        <span className="ui-error text-xs" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
