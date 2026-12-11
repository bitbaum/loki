"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { postJson } from "@/lib/api/fetch";
import { PRD_COPY } from "@/config/prd-copy";
import { PRD_NOTE_MAX, STOP_NOTE, ownerNote } from "@/lib/prd/controls";

/**
 * Watch, send a note, ask it to stop: the controls of one build session, on
 * the PRD page (redesign PRD 0A.5). The same on a phone and a computer, and
 * the same wherever the session runs: the words are queued for the machine
 * that holds the work.
 */
export function PrdSessionControls({ tab }: { tab: string }) {
  const copy = PRD_COPY.controls;
  const noteId = useId();
  const [note, setNote] = useState("");
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent"; what: string }
    | { kind: "failed"; why: string }
  >({ kind: "idle" });

  const send = async (words: string, what: string) => {
    setState({ kind: "sending" });
    try {
      const res = await postJson("/api/control/tab-inject", { tab, prompt: words });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) return setState({ kind: "failed", why: body?.error ?? copy.failed });
      setState({ kind: "sent", what });
      setNote("");
    } catch {
      setState({ kind: "failed", why: copy.failed });
    }
  };
  const busy = state.kind === "sending";

  return (
    <div className="ui-prd-controls">
      <div className="flex flex-wrap gap-2">
        <Link
          href={`/terminal?tab=${encodeURIComponent(tab)}`}
          className="ui-btn-secondary min-h-11"
        >
          {copy.watch}
        </Link>
        <button
          type="button"
          className="ui-btn-ghost min-h-11"
          disabled={busy}
          onClick={() => void send(STOP_NOTE, copy.stopSent)}
        >
          {copy.stop}
        </button>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) void send(ownerNote(note), copy.noteSent);
        }}
      >
        <label htmlFor={noteId} className="ui-prd-kicker">
          {copy.noteLabel}
        </label>
        <textarea
          id={noteId}
          className="ui-input min-h-20"
          value={note}
          maxLength={PRD_NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          placeholder={copy.notePlaceholder}
        />
        <button
          type="submit"
          className="ui-btn-secondary min-h-11 self-start"
          disabled={busy || !note.trim()}
        >
          {busy ? copy.sending : copy.sendNote}
        </button>
      </form>
      {state.kind === "sent" && (
        <p className="ui-prd-note" role="status">
          {state.what}
        </p>
      )}
      {state.kind === "failed" && (
        <p className="ui-prd-note text-status-negative" role="alert">
          {state.why}
        </p>
      )}
    </div>
  );
}
