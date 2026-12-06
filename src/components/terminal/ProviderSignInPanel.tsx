"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { panelSummary, type PanelRowView, type PanelTone } from "@/lib/agents/provider-auth";

type Payload = { runners: Array<{ channel: string; rows: PanelRowView[] }> };

const TONE_TAG: Record<PanelTone, string> = {
  positive: "ui-tag ui-tag-positive",
  warning: "ui-tag ui-tag-warning",
  neutral: "ui-tag ui-tag-neutral",
};
const TONE_DOT: Record<PanelTone, string> = {
  positive: "ui-dot-positive",
  warning: "ui-dot-warning",
  neutral: "ui-dot-neutral",
};

const rowsOf = (data: Payload | null) =>
  data?.runners.find((r) => r.channel === "cloud")?.rows ?? data?.runners[0]?.rows ?? null;

/**
 * Who is signed in, as ONE chip in the Terminal's toolbar. Owner-only: it
 * renders nothing for anyone else.
 *
 * It was a card of five rows above the terminal, each with a Sign in button —
 * also beside "Claude signed in" — which took the height of a dozen terminal
 * lines to say something that is nearly always "fine" (owner, 2026-12-05).
 * The chip says the one line; pressing it opens the rows. A row has a button
 * only where pressing it would change something (lib/agents/provider-auth).
 */
export function ProviderSignInPanel() {
  const [data, setData] = useState<Payload | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [link, setLink] = useState<{
    provider: string;
    code: string | null;
    url: string | null;
  } | null>(null);
  const root = useRef<HTMLDivElement>(null);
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
  // Closes like a menu: a press elsewhere, or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const rows = rowsOf(data);
  if (!rows) return null;
  const summary = panelSummary(rows);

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
          const d = (await fetch("/api/control/providers/auth")
            .then((x) => (x.ok ? x.json() : null))
            .catch(() => null)) as Payload | null;
          if (d) setData(d);
          const row = rowsOf(d)?.find((x) => x.id === provider);
          if (row?.status.state === "signed_in" || row?.status.state === "expires") {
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
    <div ref={root} className="relative">
      <button
        type="button"
        className="ui-chip-toggle max-w-full gap-1.5"
        aria-expanded={open}
        aria-controls="provider-sign-in"
        title="Which AI providers are signed in on the builder"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={TONE_DOT[summary.tone]} aria-hidden="true" />
        <span className="truncate">{summary.label}</span>
        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <section
          id="provider-sign-in"
          aria-label="Provider sign-in"
          className="ui-menu ui-term-providers"
        >
          {/* One grid, so every name, status and button sits in its own
              column: a note under one row no longer pushes the next aside. */}
          <ul className="ui-term-providers-grid">
            {rows.map((row) => (
              <li key={row.id} className="contents">
                <span className="text-sm text-text-primary">{row.label}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={TONE_TAG[row.tone]}>{capital(row.label_status)}</span>
                  {row.note && <span className="text-xs text-text-tertiary">{row.note}</span>}
                </span>
                <span className="justify-self-end">
                  {row.action && (
                    <button type="button" className="ui-btn-xs" onClick={() => signIn(row.id)}>
                      {row.action}
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {link && (
            <p className="mt-2 text-sm">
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
          {note && <p className="mt-2 text-sm text-text-muted">{note}</p>}
        </section>
      )}
    </div>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
