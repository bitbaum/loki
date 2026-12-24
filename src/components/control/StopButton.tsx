"use client";

import { useEffect, useState } from "react";
import { postJson, statusWords } from "@/lib/api/fetch";

const ARMED_MS = 4_000;

/**
 * Stop a run, or a session that has not opened yet. Stopping ends an agent's
 * work, so the first press asks and the second does it, like ending a session
 * in the Terminal.
 */
export function StopButton({
  runId,
  commandId,
  label,
  onStopped,
}: {
  runId?: string | null;
  /** The waiting start itself, when it has no run (a session opened by hand). */
  commandId?: string | null;
  label: string;
  onStopped?: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), ARMED_MS);
    return () => clearTimeout(t);
  }, [armed]);

  const stop = async () => {
    setArmed(false);
    setBusy(true);
    setSaid(null);
    try {
      const res = runId
        ? await postJson(`/api/orchestration/runs/${runId}/finish`, { userAbort: true })
        : await postJson(`/api/control/commands/${commandId}/cancel`, {});
      const body = (await res.json().catch(() => ({}))) as { error?: string; note?: string };
      if (!res.ok) {
        setSaid({
          text: body.error ?? `It was not stopped. ${statusWords(res.status)}`,
          failed: true,
        });
        return;
      }
      if (body.note) setSaid({ text: body.note, failed: false });
      else onStopped?.();
    } catch {
      setSaid({ text: "Not stopped: Loki could not be reached. Try again.", failed: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={busy}
        className={armed ? "ui-btn-danger min-h-11" : "ui-btn-secondary min-h-11"}
        onClick={() => (armed ? void stop() : setArmed(true))}
      >
        {busy ? "Stopping…" : armed ? "Stop it?" : label}
      </button>
      {said && (
        <span
          role="status"
          className={said.failed ? "ui-error text-xs" : "text-xs text-text-secondary"}
        >
          {said.text}
        </span>
      )}
    </span>
  );
}
