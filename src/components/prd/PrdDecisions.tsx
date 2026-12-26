"use client";

import { useState } from "react";
import { MarkdownText } from "@/components/ui/markdown-text";
import { PRD_COPY } from "@/config/prd-copy";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { postJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";
import type { OpenDecision } from "@/lib/prd/decided";

/** Keep what a person answered to one decision; true when it was kept. */
export async function answerDecision(
  where: { projectId: string; slug: string },
  key: string,
  answer: "accepted" | "not-this",
): Promise<boolean> {
  const res = await postJson(`/api/v1/projects/${where.projectId}/prd/suggestions`, {
    slug: where.slug,
    key,
    answer,
  }).catch(() => null);
  return Boolean(res?.ok);
}

/**
 * What was decided and the plan does not have yet, first on the page. Put it
 * in the plan opens a new item with its words; Not for the plan puts it away.
 */
export function PrdDecisions({
  decisions,
  projectId,
  slug,
  onPut,
  onChanged,
}: {
  decisions: readonly OpenDecision[];
  projectId: string;
  slug: string;
  onPut: (d: OpenDecision) => void;
  onChanged: () => void;
}) {
  const copy = PRD_COPY.decided;
  const timeZone = useSessionTimeZone();
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<string | null>(null);
  const shown = decisions.filter((d) => !away.has(d.key));
  if (shown.length === 0) return null;
  const setAside = async (key: string) => {
    setFailed(null);
    if (!(await answerDecision({ projectId, slug }, key, "not-this"))) return setFailed(key);
    setAway((had) => new Set([...had, key]));
    onChanged();
  };
  return (
    <section
      className="ui-prd-card ui-prd-reports"
      aria-label={copy.title(shown.length)}
      data-prd-decisions={shown.length}
    >
      <h3 className="ui-prd-kicker">{copy.title(shown.length)}</h3>
      <p className="ui-prd-note">{copy.means}</p>
      <ol className="ui-prd-suggestions">
        {shown.map((d) => (
          <li key={d.key}>
            <details>
              <summary>{d.title}</summary>
              <div className="ui-prd-sheet-text break-words">
                <MarkdownText text={d.text} />
              </div>
              <p className="ui-prd-note">{copy.from(d.by, formatViewerDateTime(d.at, timeZone))}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="ui-btn-primary min-h-11" onClick={() => onPut(d)}>
                  {copy.put}
                </button>
                <button
                  type="button"
                  className="ui-btn-ghost min-h-11"
                  onClick={() => void setAside(d.key)}
                >
                  {copy.aside}
                </button>
                {failed === d.key && (
                  <span className="ui-prd-note text-status-negative" role="alert">
                    {copy.failed}
                  </span>
                )}
              </div>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
