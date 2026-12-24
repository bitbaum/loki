"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { removeAttr, setAttr } from "@/lib/api/attrs";
import { patchJson } from "@/lib/api/fetch";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { datedNote } from "@/lib/context-packet/dated";
import { staleCountWords, type StaleField } from "@/lib/context-packet/stale-fields";

/**
 * The profile fields that may be stale, with the fix one click away (redesign
 * PRD R21.1): Still true marks a field reviewed now and leaves its text
 * alone; Update edits it; Remove deletes it. "Review all" walks them one at a
 * time. Nothing here needs a settings page.
 */
export function ProjectStaleFields({
  projectId,
  fields,
  now,
}: {
  projectId: string;
  fields: StaleField[];
  /** The clock the fields were judged against. */
  now: number;
}) {
  const timeZone = useSessionTimeZone();
  const router = useRouter();
  const base = `/api/projects/${projectId}`;
  // Decided here and now, before the page's own data catches up.
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [walking, setWalking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The field just removed, so taking it out by mistake costs nothing. */
  const [removed, setRemoved] = useState<StaleField | null>(null);

  const open = fields.filter((f) => !done.has(f.key));
  if (fields.length === 0 && !removed) return null;

  const undo = async () => {
    if (!removed) return;
    setBusy(removed.key);
    setError(null);
    try {
      const res = await setAttr(base, removed.key, removed.value);
      if (!res.ok) throw new Error("not saved");
      setRemoved(null);
      router.refresh();
    } catch {
      setError(`${removed.label} was not put back. Try again.`);
    } finally {
      setBusy(null);
    }
  };
  const undoLine = removed && (
    <p className="ui-stale-clear" role="status">
      {removed.label} was removed.
      <button
        type="button"
        className="ui-btn-ghost min-h-11"
        disabled={busy === removed.key}
        onClick={() => void undo()}
      >
        Undo
      </button>
    </p>
  );
  const problem = error && (
    <p className="text-sm text-status-warning" role="alert">
      {error}
    </p>
  );
  if (open.length === 0) {
    return (
      <section className="ui-stale" aria-label="Profile fields reviewed">
        <p className="ui-stale-clear" role="status">
          <Check className="h-4 w-4 text-status-positive" aria-hidden="true" />
          Every field is reviewed. Nothing is marked as possibly stale.
        </p>
        {undoLine}
        {problem}
      </section>
    );
  }

  const act = async (field: StaleField, what: "still-true" | "update" | "remove") => {
    setBusy(field.key);
    setError(null);
    try {
      const res =
        what === "still-true"
          ? await patchJson(`${base}/attrs`, { key: field.key })
          : what === "update"
            ? await setAttr(base, field.key, draft.trim())
            : await removeAttr(base, field.key);
      if (!res.ok) throw new Error("not saved");
      setDone((prev) => new Set(prev).add(field.key));
      setEditing(null);
      setRemoved(what === "remove" ? field : null);
      router.refresh();
    } catch {
      setError(`${field.label} was not saved. Try again.`);
    } finally {
      setBusy(null);
    }
  };

  // "Review all" shows one field at a time; otherwise the whole list.
  const shown = walking ? open.slice(0, 1) : open;
  return (
    <section className="ui-stale" aria-labelledby="stale-title">
      <header className="ui-stale-head">
        <h3 id="stale-title" className="ui-stale-title">
          {staleCountWords(open.length)}
        </h3>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          onClick={() => setWalking((v) => !v)}
        >
          {walking ? "Show the list" : "Review all"}
        </button>
      </header>
      <p className="ui-stale-why">
        These have not been changed or confirmed for a month. An AI tool is told so, and trusts them
        less. Say which are still true.
      </p>
      {undoLine}
      {problem}
      <ul className="ui-stale-list">
        {shown.map((field) => (
          <li key={field.key} className="ui-stale-item">
            <p className="ui-stale-label">
              {field.label} <span>{datedNote(field.dated, now, timeZone)}</span>
            </p>
            {editing === field.key ? (
              <>
                <textarea
                  className="ui-input min-h-24 w-full"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  aria-label={`${field.label}, new text`}
                />
                <div className="ui-stale-actions">
                  <button
                    type="button"
                    className="ui-btn-primary min-h-11"
                    disabled={busy === field.key || draft.trim().length === 0}
                    onClick={() => void act(field, "update")}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="ui-btn-ghost min-h-11"
                    onClick={() => setEditing(null)}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="ui-stale-value">{field.value}</p>
                <div className="ui-stale-actions">
                  <button
                    type="button"
                    className="ui-btn-primary min-h-11"
                    disabled={busy === field.key}
                    onClick={() => void act(field, "still-true")}
                  >
                    {busy === field.key && <Loader2 className="ui-spinner-sm" aria-hidden="true" />}
                    Still true
                  </button>
                  <button
                    type="button"
                    className="ui-btn-secondary min-h-11"
                    disabled={busy === field.key}
                    onClick={() => {
                      setDraft(field.value);
                      setEditing(field.key);
                    }}
                  >
                    Update
                  </button>
                  <button
                    type="button"
                    className="ui-btn-ghost min-h-11"
                    disabled={busy === field.key}
                    onClick={() => void act(field, "remove")}
                  >
                    Remove
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
