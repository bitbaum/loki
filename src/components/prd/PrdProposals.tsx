"use client";

import { useState } from "react";
import { PRD_COPY } from "@/config/prd-copy";
import { useFetch } from "@/hooks/use-fetch";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import type { PrdProposalsRead } from "@/app/api/v1/projects/[id]/prd/proposals/route";
import { postJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";
import { planName } from "@/lib/prd/at-a-glance";
import type { PrdProposal } from "@/lib/prd/proposals";

/**
 * A new version of the plan, or a new plan, that waits (R5.6.6): what it
 * changes, Accept, and Not this. Nothing is shown while nothing waits.
 */
export function PrdProposals({
  projectId,
  slug,
  onChanged,
}: {
  projectId: string;
  /** The plan on the page; null when the project has none yet. */
  slug: string | null;
  onChanged?: () => void;
}) {
  const url = `/api/v1/projects/${projectId}/prd/proposals`;
  const { data, refetch } = useFetch<PrdProposalsRead>(url, { timeoutMs: 35_000 });
  const [done, setDone] = useState<string | null>(null);
  const waiting = (data?.proposals ?? []).filter((p) => p.isNew || !slug || p.slug === slug);
  return (
    <>
      {done && (
        <p className="ui-prd-card ui-prd-note" role="status">
          {done}
        </p>
      )}
      {waiting.map((p) => (
        <Proposal
          key={`${p.number}:${p.head}`}
          url={url}
          proposal={p}
          onDone={(said) => {
            setDone(said);
            refetch();
            onChanged?.();
          }}
        />
      ))}
    </>
  );
}

function Proposal({
  url,
  proposal: p,
  onDone,
}: {
  url: string;
  proposal: PrdProposal;
  onDone: (said: string) => void;
}) {
  const copy = PRD_COPY.proposals;
  const timeZone = useSessionTimeZone();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const answer = async (what: "accept" | "decline") => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await postJson(url, { number: p.number, head: p.head, answer: what });
      if (res.ok) return onDone(what === "accept" ? copy.accepted : copy.declined);
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      setFailed(typeof body?.error === "string" ? body.error : copy.failed);
    } catch {
      setFailed(copy.failed);
    }
    setBusy(false);
  };
  const added = p.lines.filter((l) => l.kind === "added").length;
  return (
    <section className="ui-prd-card flex flex-col gap-3" aria-label={copy.waits(p.isNew)}>
      <h3 className="ui-prd-kicker">{copy.waits(p.isNew)}</h3>
      <p className="ui-prd-sheet-text break-words">
        <strong className="font-medium text-text-primary">{p.title}</strong>
      </p>
      <p className="ui-prd-note">
        {[
          p.isNew ? planName(p.slug) : null,
          p.at ? formatViewerDateTime(p.at, timeZone) : null,
          copy.into(p.into),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {p.lines.length > 0 ? (
        <details className="ui-prd-report-more">
          <summary>{copy.shows(added, p.lines.length - added, p.more)}</summary>
          <ul className="flex flex-col gap-2">
            {p.lines.map((line, i) => (
              <li key={i} className="ui-prd-sheet-text break-words">
                <span className="text-text-tertiary">{copy[line.kind]}</span>{" "}
                {line.kind === "removed" ? <del>{line.text}</del> : <ins>{line.text}</ins>}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="ui-prd-note">{copy.noLines}</p>
      )}
      {p.also.length > 0 && <p className="ui-prd-note break-words">{copy.also(p.also)}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="ui-btn-primary min-h-11"
          disabled={busy}
          onClick={() => void answer("accept")}
        >
          {busy ? copy.busy : copy.accept}
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void answer("decline")}
        >
          {copy.decline}
        </button>
        <a href={p.url} target="_blank" rel="noreferrer" className="ui-btn-ghost min-h-11">
          {copy.open}
        </a>
      </div>
      <p className="ui-prd-note">{copy.means}</p>
      {failed && (
        <p className="ui-prd-note text-status-negative" role="alert">
          {failed}
        </p>
      )}
    </section>
  );
}
