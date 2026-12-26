"use client";

import { PRD_COPY } from "@/config/prd-copy";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { formatViewerDateTime } from "@/lib/dates";
import type { OutsideChange, OutsidePlan } from "@/lib/prd/outside";

const OPEN = 5;

/** What reached the product and no plan knows of, newest first. */
export function PrdOutside({ read }: { read: OutsidePlan }) {
  const copy = PRD_COPY.outside;
  const timeZone = useSessionTimeZone();
  const { outside, changes, days } = read;
  if (outside.length === 0)
    return (
      <p className="ui-prd-card ui-prd-note" data-outside-plan="0">
        {copy.none(changes, days)}
      </p>
    );
  const row = (c: OutsideChange) => (
    <li key={`${c.at}-${c.title}`} className="ui-prd-sheet-text break-words">
      <strong className="font-medium text-text-primary">
        {formatViewerDateTime(c.at, timeZone)}
      </strong>{" "}
      {c.title}
      {c.number !== null && <span className="text-text-tertiary"> · #{c.number}</span>}
    </li>
  );
  return (
    <section
      className="ui-prd-card ui-prd-reports"
      aria-label={copy.title(outside.length)}
      data-outside-plan={outside.length}
    >
      <h3 className="ui-prd-kicker">{copy.title(outside.length)}</h3>
      <p className="ui-prd-note">{copy.means(outside.length, changes, days)}</p>
      <ul className="flex flex-col gap-2">{outside.slice(0, OPEN).map(row)}</ul>
      {outside.length > OPEN && (
        <details className="ui-prd-report-more">
          <summary>{PRD_COPY.shipped.more(outside.length - OPEN, outside.length)}</summary>
          <ul className="flex flex-col gap-2">{outside.slice(OPEN).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
