"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { patchJson, postJson, throwApiError } from "@/lib/api/fetch";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { ageWords, reportWords, STALE_DAYS } from "@/lib/feedback/waiting";
import { projectTitle } from "@/lib/project-display";
import type { WaitingReport } from "@/db/queries/site-feedback";

const PREVIEW = 5;

/**
 * Home's list of reports waiting for the owner: one row per report, newest
 * first, with the project, how long it has waited, and the three decisions
 * inline — Approve, Edit, Decline (the same ones the Telegram card has).
 * Reports older than STALE_DAYS are listed apart, offered for archive, and
 * are not in the count (lib/feedback/waiting.ts).
 */
export function WaitingReports({
  reports,
  onChanged,
}: {
  reports: WaitingReport[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);

  const fresh = reports.filter((r) => !r.stale);
  const stale = reports.filter((r) => r.stale);
  const shown = showAll ? fresh : fresh.slice(0, PREVIEW);

  const act = async (r: WaitingReport, key: string, run: () => Promise<Response>) => {
    setBusy(`${r.id}:${key}`);
    try {
      const res = await run();
      if (!res.ok) await throwApiError(res, "That did not work");
      const body = (await res.json().catch(() => ({}))) as { data?: { words?: string } };
      if (body.data?.words) setSaid((s) => ({ ...s, [r.id]: body.data!.words! }));
      onChanged();
    } catch (e) {
      setSaid((s) => ({ ...s, [r.id]: e instanceof Error ? e.message : "That did not work" }));
    } finally {
      setBusy(null);
    }
  };

  if (reports.length === 0) return null;
  return (
    <div className="space-y-1 pb-2" data-testid="waiting-reports">
      {shown.map((r) => (
        <Row key={r.id} r={r} busy={busy} said={said[r.id]} act={act} />
      ))}
      {fresh.length > PREVIEW && (
        <button type="button" className="ui-btn-xs mx-4" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${fresh.length}`}
        </button>
      )}
      {stale.length > 0 && (
        <div className="mt-2 border-t border-border-subtle pt-2">
          <p className="ui-inbox-empty px-4">
            Older than {STALE_DAYS} days — not counted. Archive them?
          </p>
          {stale.map((r) => (
            <div key={r.id} className="ui-inbox-row px-4">
              <div className="ui-inbox-row-main">
                <p className="ui-inbox-row-title">{projectTitle({ name: r.projectName })}</p>
                <p className="ui-inbox-row-meta">{ageWords(r.createdAt)}</p>
                <p className="ui-inbox-row-quote ui-inbox-row-quote-old">{r.text}</p>
              </div>
              <button
                type="button"
                className="ui-btn-xs"
                disabled={busy === `${r.id}:archive`}
                onClick={() =>
                  act(r, "archive", () =>
                    patchJson(`/api/feedback/${r.id}`, { status: FEEDBACK_STATUS.ARCHIVED }),
                  )
                }
              >
                Archive
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({
  r,
  busy,
  said,
  act,
}: {
  r: WaitingReport;
  busy: string | null;
  said?: string;
  act: (r: WaitingReport, key: string, run: () => Promise<Response>) => Promise<void>;
}) {
  const large = r.size === "large";
  const editHref = `/inbox/reports?project=${encodeURIComponent(r.projectName)}&focus=${r.id}&edit=1`;
  const words = reportWords(r);
  const meta = [
    ageWords(r.createdAt),
    r.source === "client" ? "from your client" : null,
    r.people > 1 ? `${r.people} people` : null,
    r.size ? (large ? "Large: needs a quote" : `Loki: ${r.size}`) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="ui-inbox-row px-4" data-feedback-id={r.id}>
      {/* Four lines, each its own block: which site, when and from whom, the
          visitor's own words, then Loki's reading of them. They were inline
          spans, so the row read "Heidi reportThe button…", and the reading
          stood in place of the words (owner's QA, 2026-12-05). */}
      <div className="ui-inbox-row-main">
        <p className="ui-inbox-row-title">{projectTitle({ name: r.projectName })}</p>
        <p className="ui-inbox-row-meta">{meta}</p>
        <blockquote className="ui-inbox-row-quote">{words.text}</blockquote>
        {words.reading && <p className="ui-inbox-row-detail">Loki reads it as: {words.reading}</p>}
        {r.risk && <p className="ui-inbox-row-detail">{r.risk}</p>}
        {said && (
          <p className="ui-inbox-row-ok" role="status">
            {said}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        <button
          type="button"
          className="ui-btn-xs"
          disabled={busy !== null}
          onClick={() => {
            if (large && !window.confirm("This looks large and may need a quote. Build it anyway?"))
              return;
            void act(r, "approve", () =>
              postJson(`/api/feedback/${r.id}/decide`, { verb: "approve" }),
            );
          }}
        >
          {busy === `${r.id}:approve` ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="h-3 w-3" aria-hidden="true" />
          )}{" "}
          Approve
        </button>
        <Link href={editHref} className="ui-btn-xs">
          Edit
        </Link>
        <button
          type="button"
          className="ui-btn-xs"
          disabled={busy !== null}
          onClick={() =>
            act(r, "decline", () => postJson(`/api/feedback/${r.id}/decide`, { verb: "decline" }))
          }
        >
          Decline
        </button>
      </div>
    </div>
  );
}
