"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { SESSION_STATE_LABEL, type SessionState } from "@/lib/execution-status";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { SESSION_KEEP_LINE } from "@/lib/session-keep";
import { readableTabName } from "./terminal-tab-order";

const STATE_DOT: Record<SessionState, string> = {
  working: "ui-dot-positive",
  waiting: "ui-dot-warning",
  failed: "ui-dot-negative",
  queued: "ui-dot-neutral",
  idle: "ui-dot-neutral",
  done: "ui-dot-neutral",
};

const MACHINE_LABEL: Record<string, string> = { cloud: "Cloud", local: "Your computer" };

/** "Heidi · drills and verb forms" — the project, then what the session is for. */
export function sessionLine(s: Pick<SessionIndexRow, "projectKey" | "title">): string {
  const project = readableTabName(s.projectKey);
  return s.title ? `${project} · ${s.title}` : project;
}

/**
 * Every session, on every machine, behind one chip: the ones open now, and
 * the ones that ended but can be picked up where they stopped. One action a
 * row: Open a live one, Resume an ended one.
 *
 * Until now the Terminal showed only the tabs a builder had open this minute.
 * A lane that finished overnight was gone from the page, and the way back to
 * its work was a new session that knew nothing about it (owner, 2026-12-05).
 */
export function TerminalSessionList({
  sessions,
  onOpen,
  onChanged,
}: {
  sessions: readonly SessionIndexRow[];
  /** Show a live session's tab (and switch to its machine). */
  onOpen: (session: SessionIndexRow) => void;
  /** Something was resumed: read the list again. */
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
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

  const owned = sessions.filter((s) => s.tab);
  if (owned.length === 0) return null;
  const live = owned.filter((s) => s.liveness === "live_pty");
  const resumable = owned.filter((s) => s.liveness === "ended_resumable");
  const asking = live.filter((s) => s.state === "waiting").length;

  async function resume(s: SessionIndexRow) {
    if (!s.tab) return;
    setBusy(s.id);
    setNote(null);
    try {
      const res = await fetch("/api/control/tab-inject", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tab: s.tab,
          session: "resume",
          prompt: "Continue where you left off. First say in two lines where things stand.",
        }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setNote(body?.error ?? "Could not resume this session.");
        return;
      }
      setNote(`${sessionLine(s)} is being reopened.`);
      onChanged();
    } catch {
      setNote("Could not reach Loki. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const row = (s: SessionIndexRow) => (
    <li key={s.id} className="ui-term-session-row">
      <span className={STATE_DOT[s.state]} aria-hidden="true" />
      <span className="min-w-0">
        <span className="block truncate text-sm text-text-primary">{sessionLine(s)}</span>
        <span className="block truncate text-xs text-text-tertiary">
          {[
            SESSION_STATE_LABEL[s.state],
            s.model,
            MACHINE_LABEL[s.machine] ?? s.machine,
            s.heavyLockSince
              ? SESSION_KEEP_LINE["lock-held"]
              : s.heavyLockWaitSince
                ? SESSION_KEEP_LINE["lock-wait"]
                : s.keptOpen
                  ? SESSION_KEEP_LINE[s.keptOpen]
                  : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      {s.liveness === "live_pty" ? (
        <button
          type="button"
          className="ui-btn-xs"
          onClick={() => {
            onOpen(s);
            setOpen(false);
          }}
        >
          Open
        </button>
      ) : (
        <button
          type="button"
          className="ui-btn-xs"
          disabled={busy === s.id}
          onClick={() => void resume(s)}
        >
          {busy === s.id ? "Resuming…" : "Resume"}
        </button>
      )}
    </li>
  );

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="ui-chip-toggle gap-1.5"
        aria-expanded={open}
        aria-controls="terminal-session-list"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={asking ? "ui-dot-warning" : "ui-dot-neutral"} aria-hidden="true" />
        {asking
          ? `${asking} asking you`
          : `${live.length} open${resumable.length ? ` · ${resumable.length} to resume` : ""}`}
        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <section
          id="terminal-session-list"
          aria-label="Sessions"
          className="ui-menu ui-term-sessions"
        >
          {live.length > 0 && (
            <>
              <h2 className="ui-term-sessions-head">Open now</h2>
              <ul>{live.map(row)}</ul>
            </>
          )}
          {resumable.length > 0 && (
            <>
              <h2 className="ui-term-sessions-head">Ended, can be resumed</h2>
              <ul>{resumable.map(row)}</ul>
            </>
          )}
          {note && <p className="px-3 pt-2 text-xs text-text-secondary">{note}</p>}
        </section>
      )}
    </div>
  );
}
