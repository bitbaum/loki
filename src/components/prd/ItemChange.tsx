"use client";

import { useState } from "react";
import { PRD_CHANGE_COPY as C } from "@/config/prd-copy";
import { postJson } from "@/lib/api/fetch";

/**
 * Inside a PRD item: say what should be different and the item is reworded at
 * once (PRD compute-continuity R942). The change is the account's own layer;
 * `onChanged` reloads the PRD so every place the item shows has the new words.
 */
export function ItemChange({
  projectId,
  slug,
  item,
  yourChanges,
  onChanged,
}: {
  projectId: string;
  slug: string;
  item: string;
  yourChanges: string[];
  onChanged: () => void;
}) {
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const url = `/api/v1/projects/${projectId}/prd/item`;

  const change = async () => {
    if (words.trim().length < 2 || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await postJson(url, { slug, item, comment: words });
      const body = (await res.json().catch(() => null)) as {
        kept?: boolean;
        error?: string;
      } | null;
      if (!res.ok) return setNote({ text: body?.error ?? C.failed, bad: true });
      if (!body?.kept) return setNote({ text: C.unchanged });
      setWords("");
      setNote({ text: C.changed });
      onChanged();
    } catch {
      setNote({ text: C.failed, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, item }),
      });
      if (res.ok) {
        setNote(null);
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      data-item-change={item}
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void change();
      }}
    >
      <label htmlFor={`prd-change-${item}`} className="ui-prd-sheet-heading">
        {C.label}
      </label>
      <textarea
        id={`prd-change-${item}`}
        value={words}
        onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void change();
        }}
        rows={2}
        maxLength={1000}
        placeholder={C.placeholder}
        className="ui-assist-input min-h-16 w-full resize-y text-sm"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={busy || words.trim().length < 2}
          className="ui-btn-primary ui-btn-sm"
        >
          {busy ? C.sending : C.send}
        </button>
        {yourChanges.length > 0 && (
          <button
            type="button"
            onClick={undo}
            disabled={busy}
            className="ui-btn-ghost ui-btn-sm"
            data-item-undo
          >
            {C.undo}
          </button>
        )}
      </div>
      {note && (
        <p
          role="status"
          className={`text-xs ${note.bad ? "text-status-negative" : "text-text-secondary"}`}
        >
          {note.text}
        </p>
      )}
      {yourChanges.length > 0 && (
        <details className="text-text-tertiary text-xs">
          <summary className="cursor-pointer">{C.yours(yourChanges.length)}</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {yourChanges.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </details>
      )}
    </form>
  );
}
