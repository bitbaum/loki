"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";
import type { PanelRowView, PanelTone } from "@/lib/agents/provider-auth";
import { developmentRows, providerChip, sessionProviderNeed } from "@/lib/agents/provider-chip";

type Payload = { runners: Array<{ channel: string; rows: PanelRowView[] }> };
type SignInLink = { provider: string; code: string | null; url: string | null };
type State = { rows: PanelRowView[] | null; note: string | null; link: SignInLink | null };

const TONE_DOT: Record<PanelTone, string> = {
  positive: "ui-dot-positive",
  warning: "ui-dot-warning",
  neutral: "ui-dot-neutral",
};

const rowsOf = (data: Payload | null) =>
  data?.runners.find((r) => r.channel === "cloud")?.rows ?? data?.runners[0]?.rows ?? null;

// One store for the page: the chip, its sheet and the banner read the same
// rows and the same sign-in in progress, from one fetch.
let state: State = { rows: null, note: null, link: null };
const listeners = new Set<() => void>();
let loaded = false;
function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  if (!loaded) {
    loaded = true;
    void refresh();
  }
  return () => listeners.delete(l);
}
const EMPTY: State = { rows: null, note: null, link: null };
async function refresh(): Promise<PanelRowView[] | null> {
  const d = (await fetch("/api/control/providers/auth")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)) as Payload | null;
  const rows = rowsOf(d);
  if (rows) set({ rows });
  return rows;
}
const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));

async function signIn(provider: string) {
  const r = await fetch("/api/control/providers/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider }),
  }).catch(() => null);
  if (!r?.ok) {
    const j = (await r?.json().catch(() => null)) as { error?: string } | null;
    set({ note: j?.error ?? "Sign-in did not start." });
    return;
  }
  set({ note: "Starting sign-in…" });
  const { resultUrl } = (await r.json()) as { resultUrl: string };
  for (let i = 0; i < 40; i++) {
    await wait(1500);
    const a = await fetch(resultUrl)
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null);
    if (a?.status === "ready") {
      set({ note: null, link: { provider, code: a.code ?? null, url: a.url ?? null } });
      // The row flips to signed in when the CLI finishes.
      for (let j = 0; j < 100; j++) {
        await wait(5000);
        const row = (await refresh())?.find((x) => x.id === provider);
        if (row?.status.state === "signed_in" || row?.status.state === "expires") {
          set({ link: null });
          return;
        }
      }
      return;
    }
    if (a?.status === "error") {
      set({ note: a.error ?? "Sign-in failed." });
      return;
    }
  }
  set({ note: "The runner did not answer. It may need its next update." });
}

function useProviders(): State {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
}

/**
 * Who is signed in, as one small chip in the session header: a dot and one
 * word (Ready · Sign in · Expiring). A press opens the development providers
 * (Claude, Codex, Gemini), each with a button only where pressing it would
 * change something. Owner-only: the route answers no one else, and then the
 * chip is not drawn.
 */
export function ProviderChip({ className }: { className?: string }) {
  const { rows, note, link } = useProviders();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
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
  if (!rows) return null;
  const chip = providerChip(rows);
  // All is well: nothing to say. A green "Ready" beside a session's "Idle"
  // read as a second status of the session (2 Jan 2027).
  if (chip.tone === "positive" && !open) return null;
  const dev = developmentRows(rows);
  return (
    <div ref={root} className={cn("relative shrink-0", className)}>
      <button
        type="button"
        className="ui-provider-chip ui-tap-overlay"
        aria-expanded={open}
        aria-controls="provider-sign-in"
        aria-label={`AI sign-in: ${chip.word}`}
        title="Which AI tools are signed in on the builder"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={cn("ui-dot", TONE_DOT[chip.tone])} aria-hidden="true" />
        {chip.word}
      </button>
      {open && (
        <section id="provider-sign-in" aria-label="AI sign-in" className="ui-provider-sheet">
          <p className="ui-provider-sheet-title">Signed in on the builder</p>
          <ul className="ui-provider-rows">
            {dev.map((row) => (
              <li key={row.id} className="ui-provider-row">
                <span className={cn("ui-dot", TONE_DOT[row.tone])} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-text-primary">{row.label}</span>
                  <span className="block text-micro text-text-tertiary">
                    {row.note && row.warn ? row.note : row.label_status}
                  </span>
                </span>
                {row.action && (
                  <button
                    type="button"
                    className="ui-btn-xs ui-tap-overlay shrink-0"
                    onClick={() => void signIn(row.id)}
                  >
                    {row.action}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <SignInProgress note={note} link={link} />
        </section>
      )}
    </div>
  );
}

/**
 * The one line that asks for a sign-in, above the session — only when the
 * provider this session runs on cannot work without one. Otherwise nothing.
 */
export function ProviderBanner({ agentId }: { agentId: string | null | undefined }) {
  const { rows, note, link } = useProviders();
  const need = rows ? sessionProviderNeed(rows, agentId) : null;
  if (!need) return null;
  return (
    <div className="ui-provider-banner" role="status">
      <span className="ui-dot ui-dot-warning" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {need.line}
        <SignInProgress note={note} link={link?.provider === need.id ? link : null} />
      </span>
      <button
        type="button"
        className="ui-btn-xs ui-tap-overlay shrink-0"
        onClick={() => void signIn(need.id)}
      >
        {need.action}
      </button>
    </div>
  );
}

function SignInProgress({ note, link }: { note: string | null; link: SignInLink | null }) {
  return (
    <>
      {link && (
        <span className="mt-1 block text-sm">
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
        </span>
      )}
      {note && <span className="mt-1 block text-sm text-text-muted">{note}</span>}
    </>
  );
}
