"use client";

import { useState } from "react";
import { PRD_COPY } from "@/config/prd-copy";
import { postJson } from "@/lib/api/fetch";
import type { PrdStatusList } from "@/lib/prd/page-data";
import { suggestionKey, type PrdSuggestion } from "@/lib/prd/suggestions";

/**
 * What the build suggests the PRD should say (R5.5), each with its reason.
 * Accept opens the change with the suggestion's words; Not this puts it away.
 */
export function PrdSuggestions({
  list,
  projectId,
  slug,
  onAccept,
}: {
  list: PrdStatusList;
  projectId?: string;
  slug: string;
  /** Null for someone who may only read. */
  onAccept: ((s: PrdSuggestion) => void) | null;
}) {
  const copy = PRD_COPY.suggestions;
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<string | null>(null);
  const shown = (list.suggestions ?? []).filter((s) => !away.has(suggestionKey(s)));
  if (shown.length === 0) return null;
  const notThis = async (key: string) => {
    setFailed(null);
    const res = await postJson(`/api/v1/projects/${projectId}/prd/suggestions`, {
      slug,
      key,
      answer: "not-this",
    }).catch(() => null);
    if (res?.ok) setAway((had) => new Set([...had, key]));
    else setFailed(key);
  };
  return (
    <section className="ui-prd-card ui-prd-reports" aria-label={copy.title(shown.length)}>
      <h3 className="ui-prd-kicker">{copy.title(shown.length)}</h3>
      <p className="ui-prd-note">
        {copy.rule} {copy.from(list.branch)}.
      </p>
      <ol className="ui-prd-suggestions">
        {shown.map((s) => {
          const key = suggestionKey(s);
          return (
            <li key={key}>
              <details>
                <summary>{s.title}</summary>
                <p className="ui-prd-sheet-text">{s.text}</p>
                {onAccept && projectId && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="ui-btn-secondary min-h-11"
                      onClick={() => onAccept(s)}
                    >
                      {copy.accept}
                    </button>
                    <button
                      type="button"
                      className="ui-btn-ghost min-h-11"
                      onClick={() => void notThis(key)}
                    >
                      {copy.notThis}
                    </button>
                    {failed === key && (
                      <span className="ui-prd-note text-status-negative" role="alert">
                        {copy.failed}
                      </span>
                    )}
                  </div>
                )}
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
