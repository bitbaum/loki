"use client";

import { useEffect, useState } from "react";
import type { PanelRowView } from "@/lib/agents/provider-auth";

type Payload = { runners: Array<{ channel: string; rows: PanelRowView[] }> };

/** Owner-only: shows sign-in status per provider. Renders nothing for anyone else. */
export function ProviderSignInPanel() {
  const [data, setData] = useState<Payload | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [link, setLink] = useState<{
    provider: string;
    code: string | null;
    url: string | null;
  } | null>(null);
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
    if (!r.ok) {
      setNote(
        ((await r.json().catch(() => null)) as { error?: string } | null)?.error ??
          "Sign-in did not start.",
      );
      return;
    }
    setNote("Starting sign-in…");
    const { resultUrl } = (await r.json()) as { resultUrl: string };
    for (let i = 0; i < 40; i++) {
      await new Promise((res) => setTimeout(res, 1500));
      const a = await fetch(resultUrl)
        .then((x) => (x.ok ? x.json() : null))
        .catch(() => null);
      if (a?.status === "ready") {
        setNote(null);
        setLink({ provider, code: a.code ?? null, url: a.url ?? null });
        // Poll status: the row flips to signed in when the CLI finishes.
        for (let j = 0; j < 100; j++) {
          await new Promise((res) => setTimeout(res, 5000));
          const d = await fetch("/api/control/providers/auth")
            .then((x) => (x.ok ? x.json() : null))
            .catch(() => null);
          if (d) setData(d);
          const row = (d?.runners?.[0]?.rows ?? []).find((x: PanelRowView) => x.id === provider);
          if (row?.status?.state === "signed_in" || row?.status?.state === "expires") {
            setLink(null);
            return;
          }
        }
        return;
      }
      if (a?.status === "error") {
        setNote(a.error ?? "Sign-in failed.");
        return;
      }
    }
    setNote("The runner did not answer. It may need its next update.");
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
                {row.warn && row.id === "claude" ? " — sign in again soon" : ""}
              </span>
              {row.note && <span className="block text-danger">{row.note}</span>}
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
      {link && (
        <p className="mt-2">
          Approve on your phone:{" "}
          {link.url && (
            <a href={link.url} target="_blank" rel="noreferrer" className="underline">
              open the sign-in page
            </a>
          )}
          {link.code && (
            <>
              {" "}
              and enter <strong>{link.code}</strong>
            </>
          )}
        </p>
      )}
      {note && <p className="mt-2 text-text-muted">{note}</p>}
    </section>
  );
}
