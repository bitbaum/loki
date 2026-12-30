"use client";

import { useEffect, useState } from "react";
import { getLokiDesktop } from "@/components/desktop/types";
import { MACHINES_COPY } from "@/config/machines";
import { useInsideFleetRunner } from "@/hooks/use-inside-fleet-runner";

const C = MACHINES_COPY.computer;

/**
 * Inside Loki Desktop, when this computer is not paired yet. The sign-in
 * handoff can leave the window signed in and the computer still unpaired.
 * A browser never sees this: it has no bridge, and the download stays there.
 */
export function ConnectThisComputer() {
  const inside = useInsideFleetRunner();
  const [paired, setPaired] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!inside) return;
    let alive = true;
    const bridge = getLokiDesktop();
    const read = bridge?.machinePaired ? bridge.machinePaired() : Promise.resolve(false);
    void read
      .then((value) => {
        if (alive) setPaired(value);
      })
      .catch(() => {
        if (alive) setPaired(false);
      });
    return () => {
      alive = false;
    };
  }, [inside]);

  if (!inside || paired !== false) return null;

  const ask = async () => {
    setAsking(true);
    setError(null);
    const answer = await getLokiDesktop()?.connectInBrowser?.().catch(() => null);
    if (answer?.ok || answer?.error === "again") return;
    setAsking(false);
    setError(answer?.error ?? "The browser did not open. Try again.");
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-text-secondary">{asking ? C.connecting : C.connectWhy}</p>
      <button type="button" className="ui-btn-primary min-h-11" onClick={() => void ask()}>
        {C.connect}
      </button>
      {error && (
        <p role="alert" className="ui-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** True inside Loki Desktop, so a download link is the wrong next step. */
export function useHideDesktopDownload(): boolean {
  return useInsideFleetRunner();
}
