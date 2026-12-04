"use client";

import { useEffect, useState } from "react";
import type { PanelRowView } from "@/lib/agents/provider-auth";

type Payload = { runners: Array<{ channel: string; rows: PanelRowView[] }> };

/** Owner-only: shows sign-in status per provider. Renders nothing for anyone else. */
export function ProviderSignInPanel() {
  const [data, setData] = useState<Payload | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/control/providers/auth")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => live && j && setData(j))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!data) return null;
  const rows = data.runners.find((r) => r.channel === "cloud")?.rows ?? data.runners[0]?.rows;
  if (!rows) return null;
  async function signIn(provider: string) {
    const r = await fetch("/api/control/providers/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider }),
    });
    setNote(r.ok ? null : "Sign-in from here is not switched on yet.");
  }
  return (
    <section aria-label="Provider sign-in" className="rounded-lg border border-border p-3 text-sm">
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3">
            <span>
              {row.label}{" "}
              <span className={row.warn ? "text-danger" : "text-text-muted"}>
                {row.locked ? row.lockedNote : row.label_status}
                {row.warn ? " — sign in again soon" : ""}
              </span>
            </span>
            {!row.locked && (
              <button
                type="button"
                className="ui-btn ui-btn-primary"
                disabled={!row.canSignIn}
                onClick={() => signIn(row.id)}
              >
                Sign in
              </button>
            )}
          </li>
        ))}
      </ul>
      {note && <p className="mt-2 text-text-muted">{note}</p>}
    </section>
  );
}
