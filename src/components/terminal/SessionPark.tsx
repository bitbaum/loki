"use client";

import { useEffect, useState } from "react";
import { postJson } from "@/lib/api/fetch";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sourceOfMachine } from "@/config/terminal-modes";

const HOLDS = {
  uncommitted: "It has changes that are in no commit.",
  unpushed: "It has commits that are not pushed.",
} as const;

const STILL_OPEN_MS = 90_000;

/** A session that is done but stays open only for the work in its folder
 *  (R140.1): save that work and close it, in one press. */
export function SessionPark({ session }: { session: SessionIndexRow }) {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const why = session.keptOpen;
  // Closed, this row goes away with its session. Still here after a while: say so.
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => {
      setBusy(false);
      setSaid("It is still open: its work could not be saved, or its computer did not answer.");
    }, STILL_OPEN_MS);
    return () => clearTimeout(timer);
  }, [busy]);
  const quiet = session.state === "idle" || session.state === "done";
  if (!session.tab || !quiet || (why !== "uncommitted" && why !== "unpushed")) return null;
  const park = () => {
    setBusy(true);
    setSaid(null);
    postJson("/api/control/close-tab", {
      tab: session.tab,
      channel: sourceOfMachine(session.machine) === "machine" ? "local" : "cloud",
      saveWork: true,
    }).then(
      () => setSaid("Saving its work. It closes when that is done, and stays open if it cannot."),
      (e: unknown) => {
        setBusy(false);
        setSaid(e instanceof Error ? e.message : "It was not closed. Try again.");
      },
    );
  };
  return (
    <div className="ui-card-shell flex flex-wrap items-center gap-3 p-3" data-testid="session-park">
      <p className="min-w-0 flex-1 text-sm text-text-secondary">
        {HOLDS[why]} Loki keeps it open for that. Closed, its work is on a branch in the
        project&apos;s folder, and you can go on from it later.
      </p>
      <button type="button" className="ui-btn-secondary min-h-11" disabled={busy} onClick={park}>
        Save its work and close it
      </button>
      {said && (
        <p className="w-full text-sm text-text-secondary" role="status">
          {said}
        </p>
      )}
    </div>
  );
}
