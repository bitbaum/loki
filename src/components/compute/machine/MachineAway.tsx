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
  const [password, setPassword] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);

  const proveAgain = async () => {
    setBusy(true);
    const res = await postJson("/api/account/reauth", { password }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setBusy(false);
    if (!res?.ok) {
      setSaid(body?.error ?? "That password did not match.");
      return;
    }
    setNeedsPassword(false);
    setPassword("");
    setSaid("You are confirmed. Ask again to turn the setting on.");
  };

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
      if (res?.status === 401 && on) setNeedsPassword(true);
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
      {needsPassword && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void proveAgain();
          }}
        >
          <label className="flex flex-col gap-1 text-sm text-text-secondary">
            Password
            <input
              className="ui-input min-h-11"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <button type="submit" className="ui-btn-secondary min-h-11" disabled={busy}>
            Confirm it is you
          </button>
        </form>
      )}
      {said && (
        <p className="text-sm text-text-secondary" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
