"use client";

import { useState, type FormEvent } from "react";
import { postJson, throwApiError } from "@/lib/api/fetch";

/**
 * Nothing open, and a task in mind: say it here and it starts on the project
 * (R88). The same send as a session's box, so a builder that is off or full
 * answers in its own words.
 */
export function TerminalTaskBox({ project, onSent }: { project: string; onSent?: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    const prompt = text.trim();
    if (!prompt || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await postJson("/api/control/tab-inject", { tab: project, prompt });
      if (!res.ok) await throwApiError(res, "Could not send it. Try again.");
      const sent = (await res.json().catch(() => ({}))) as { message?: string };
      setText("");
      setNote(sent.message ?? `Sent to ${project}. Its session opens here.`);
      onSent?.();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not send it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-2 flex flex-col gap-2" onSubmit={send}>
      <textarea
        className="ui-input"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`What should happen on ${project}?`}
        aria-label={`Task for ${project}`}
      />
      <button type="submit" className="ui-btn-primary self-start" disabled={busy || !text.trim()}>
        {busy ? "Sending…" : "Start"}
      </button>
      {note && (
        <p className="ui-page-subtitle mb-0" role="status">
          {note}
        </p>
      )}
    </form>
  );
}
