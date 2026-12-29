"use client";

import { useState } from "react";
import { postJson } from "@/lib/api/fetch";

/**
 * Ask to watch or control this computer while nobody is at it.
 * Turning either on needs a fresh sign-in and a yes on the computer.
 */
export function MachineAway({ machineId }: { machineId: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = async (permission: "view" | "control", on: boolean) => {
    setBusy(true);
    setSaid(null);
    const res = await postJson(`/api/machines/${encodeURIComponent(machineId)}/away`, {
      permission,
      on,
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      error?: string;
      waiting?: boolean;
    } | null;
    setBusy(false);
    if (!res?.ok) {
      setSaid(body?.error ?? "That did not work.");
      return;
    }
    setSaid(
      on
        ? "Confirm on that computer. This page alone cannot turn it on."
        : "That is off. A live session on this computer has ended.",
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-text-secondary">
        Watching or controlling while you are away needs a fresh sign-in and a yes on this computer.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void ask("view", true)}
        >
          Allow viewing while I am away
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void ask("control", true)}
        >
          Allow control while I am away
        </button>
        <button
          type="button"
          className="ui-btn-ghost min-h-11"
          disabled={busy}
          onClick={() => void ask("view", false)}
        >
          Turn away access off
        </button>
      </div>
      {said && (
        <p className="text-sm text-text-secondary" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
