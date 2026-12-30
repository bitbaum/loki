"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { postJson } from "@/lib/api/fetch";
import { sharedAuthClient } from "@/lib/auth/shared/client";
import { endRemoteSessionsThen } from "@/lib/end-remote-sessions";

/**
 * Ask to watch or control this computer while nobody is at it.
 * Turning either on needs a fresh sign-in and a yes on the computer.
 */
export function MachineAway({
  machineId,
  viewOn = false,
  controlOn = false,
}: {
  machineId: string;
  viewOn?: boolean;
  controlOn?: boolean;
}) {
  const [view, setView] = useState(viewOn);
  const [control, setControl] = useState(controlOn);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [needsProof, setNeedsProof] = useState(false);
  const [hasPassword, setHasPassword] = useState(false);
  const [hasPasskey, setHasPasskey] = useState(false);

  const loadWays = async () => {
    const res = await fetch("/api/account/reauth").catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      ok?: boolean;
      password?: boolean;
      passkey?: boolean;
    } | null;
    setHasPassword(body?.password === true);
    setHasPasskey(body?.passkey === true);
  };

  const proveAgain = async () => {
    setBusy(true);
    const res = await postJson("/api/account/reauth", { password }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setBusy(false);
    if (!res?.ok) {
      setSaid(body?.error ?? "That password did not match.");
      return;
    }
    setNeedsProof(false);
    setPassword("");
    setSaid("You are confirmed. Ask again to turn the setting on.");
  };

  const proveWithPasskey = async () => {
    setBusy(true);
    const result = await sharedAuthClient.signIn.passkey().catch(() => null);
    setBusy(false);
    if (result && !result.error) {
      setNeedsProof(false);
      setSaid("You are confirmed. Ask again to turn the setting on.");
      return;
    }
    setSaid("That passkey did not confirm it is you.");
  };

  const signInAgain = () => {
    const next = `${window.location.pathname}${window.location.search}`;
    void endRemoteSessionsThen(() => {
      void signOut({
        callbackUrl: `/sign-in?callbackUrl=${encodeURIComponent(next)}`,
      });
    });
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
      if (res?.status === 401 && on) {
        setNeedsProof(true);
        await loadWays();
      }
      setSaid(body?.error ?? "That did not work.");
      return;
    }
    if (!on) {
      if (permission === "view") setView(false);
      setControl(false);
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
      <p className="text-sm text-text-secondary">
        Viewing while away is {view ? "On" : "Off"}. Control while away is {control ? "On" : "Off"}.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void ask("view", !view)}
        >
          {view ? "Turn viewing while away off" : "Allow viewing while I am away"}
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void ask("control", !control)}
        >
          {control ? "Turn control while away off" : "Allow control while I am away"}
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void fetch(`/api/machines/${encodeURIComponent(machineId)}/screen-share`, {
              method: "POST",
            })
              .then((res) => {
                setSaid(
                  res.ok
                    ? "Screen sharing is off on that computer. The next view asks again there."
                    : "That computer could not be told to stop sharing. Turn it off in Loki Desktop’s tray.",
                );
              })
              .finally(() => setBusy(false));
          }}
        >
          Stop sharing this screen
        </button>
      </div>
      {needsProof && (
        <div className="flex flex-col gap-2">
          {hasPassword && (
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
          <div className={hasPasskey ? "grid grid-cols-2 gap-2" : "grid grid-cols-1 gap-2"}>
            {hasPasskey && (
              <button
                type="button"
                className="ui-btn-secondary min-h-11"
                disabled={busy}
                onClick={() => void proveWithPasskey()}
              >
                Use a passkey
              </button>
            )}
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              disabled={busy}
              onClick={signInAgain}
            >
              Sign in again
            </button>
          </div>
        </div>
      )}
      {said && (
        <p className="text-sm text-text-secondary" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
