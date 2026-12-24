"use client";

import { PRD_COPY } from "@/config/prd-copy";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { formatViewerDateTime } from "@/lib/dates";
import type { ShippedSince } from "@/lib/prd/shipped";

const OPEN = 5;

/** What was merged after this version of the PRD was written, newest first (R119). */
export function PrdShipped({ shipped }: { shipped: ShippedSince }) {
  const copy = PRD_COPY.shipped;
  const timeZone = useSessionTimeZone();
  const row = (m: ShippedSince["merges"][number]) => (
    <li key={`${m.at}-${m.title}`} className="ui-prd-sheet-text break-words">
      <strong className="font-medium text-text-primary">
        {formatViewerDateTime(m.at, timeZone)}
      </strong>{" "}
      {m.title}
      <span className="text-text-tertiary">
        {" "}
        · {[m.number ? copy.pull(m.number) : null, copy.live(m.live)].filter(Boolean).join(" · ")}
      </span>
    </li>
  );
  return (
    <section className="ui-prd-card ui-prd-reports" aria-label={copy.title(shipped.total)}>
      <h3 className="ui-prd-kicker">{copy.title(shipped.total)}</h3>
      <p className="ui-prd-note">
        {copy.since(formatViewerDateTime(shipped.since, timeZone), shipped.live, shipped.total)}
      </p>
      <ul className="flex flex-col gap-2">{shipped.merges.slice(0, OPEN).map(row)}</ul>
      {shipped.merges.length > OPEN && (
        <details className="ui-prd-report-more">
          <summary>{copy.more(shipped.merges.length - OPEN, shipped.total)}</summary>
          <ul className="flex flex-col gap-2">{shipped.merges.slice(OPEN).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
