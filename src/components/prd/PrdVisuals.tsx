"use client";

import { useMemo, useState } from "react";
import { Maximize2 } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { PRD_COPY, PRD_STATUS_LABEL } from "@/config/prd-copy";
import type { PrdPageData, PrdPageItem } from "@/lib/prd/page-data";
import { buildTimeline, dependencyView, machineMap } from "@/lib/prd/visuals";

type Which = "machines" | "today" | "holding";
/** On the page each aid shows its first rows; full screen shows all of them. */
const ON_PAGE = 4;

/**
 * The PRD page's visual aids beside the rotorelief (redesign PRD 9A.1, R5.1).
 * Each names the one question it answers, is drawn from the page's own data,
 * says the same thing in words for a screen reader, and opens full screen.
 * Nothing moves, so there is no motion to switch off.
 */
export function PrdVisuals({
  data,
  items,
  now,
  onSelect,
}: {
  data: Pick<PrdPageData, "reports" | "readAt">;
  items: PrdPageItem[];
  /** For a fixture; the page uses the time its evidence was read. */
  now?: number;
  onSelect: (itemId: string) => void;
}) {
  const copy = PRD_COPY.visuals;
  const [open, setOpen] = useState<Which | null>(null);
  const at = now ?? Date.parse(data.readAt);
  const machines = useMemo(() => machineMap(items), [items]);
  const today = useMemo(
    () => buildTimeline({ items, reports: data.reports, now: at }),
    [items, data.reports, at],
  );
  const holding = useMemo(() => dependencyView(items), [items]);

  const pick = (id: string) => {
    setOpen(null);
    onSelect(id);
  };
  const idButton = (id: string, extra?: string) => (
    <button key={id} type="button" className="ui-prd-vis-id" onClick={() => pick(id)}>
      {id}
      {extra ? <span className="ui-prd-vis-id-note">{extra}</span> : null}
    </button>
  );
  const clock = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Zurich",
    }).format(new Date(iso));

  const body: Record<Which, (all: boolean) => React.ReactNode> = {
    machines: (all) =>
      machines.rows.length === 0 ? (
        <p className="ui-prd-vis-none">{copy.machines.none}</p>
      ) : (
        <ul className="ui-prd-vis-machines">
          {(all ? machines.rows : machines.rows.slice(0, ON_PAGE)).map((row) => (
            <li key={row.machine ?? "none"} className="ui-prd-vis-machine">
              <p className="ui-prd-vis-machine-name">{row.machine ?? copy.machines.notRecorded}</p>
              <div className="ui-prd-vis-ids">
                {row.sessions.map((s) =>
                  idButton(s.itemId, [s.aiTool, copy.state[s.state]].filter(Boolean).join(" · ")),
                )}
              </div>
            </li>
          ))}
        </ul>
      ),
    today: (all) =>
      today.entries.length === 0 ? (
        <p className="ui-prd-vis-none">{copy.today.none}</p>
      ) : (
        <ol className="ui-prd-vis-line">
          {(all ? today.entries : today.entries.slice(0, ON_PAGE)).map((entry) => (
            <li key={`${entry.at}-${entry.text}`} className="ui-prd-vis-event">
              <time dateTime={entry.at} className="ui-prd-vis-time">
                {clock(entry.at)}
              </time>
              <span className="ui-prd-vis-event-text">{entry.text}</span>
            </li>
          ))}
        </ol>
      ),
    holding: (all) =>
      holding.rows.length === 0 ? (
        <p className="ui-prd-vis-none">{copy.holding.none}</p>
      ) : (
        <ul className="ui-prd-vis-holds">
          {(all ? holding.rows : holding.rows.slice(0, ON_PAGE)).map((row) => (
            <li key={row.id} className="ui-prd-vis-hold">
              {idButton(row.id)}
              <span className="ui-prd-vis-arrow" aria-hidden="true">
                {copy.holding.names}
              </span>
              <span className="sr-only">{copy.holding.namesWords}</span>
              <div className="ui-prd-vis-ids">
                {row.waitsOn.map((w) => idButton(w.id, PRD_STATUS_LABEL[w.status]))}
              </div>
            </li>
          ))}
        </ul>
      ),
  };
  const count: Record<Which, number> = {
    machines: machines.rows.length,
    today: today.entries.length,
    holding: holding.rows.length,
  };
  const text: Record<Which, string> = {
    machines: machines.text,
    today: today.text,
    holding: holding.text,
  };

  return (
    <div className="ui-prd-visuals">
      {(["machines", "today", "holding"] as const).map((which) => (
        <section key={which} className="ui-prd-card ui-prd-vis" aria-label={copy[which].question}>
          <div className="ui-prd-vis-head">
            <p className="ui-prd-kicker">{copy[which].question}</p>
            <button
              type="button"
              className="ui-prd-vis-open"
              aria-label={copy.openFull(copy[which].question)}
              onClick={() => setOpen(which)}
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {/* The same thing in words, for a reader who cannot see the drawing. */}
          <p className="sr-only">{text[which]}</p>
          {body[which](false)}
          {count[which] > ON_PAGE && (
            <button type="button" className="ui-prd-vis-more" onClick={() => setOpen(which)}>
              {copy.more(count[which] - ON_PAGE)}
            </button>
          )}
          {which === "holding" && holding.rows.length > 0 && (
            <p className="ui-prd-vis-source">{copy.holding.source}</p>
          )}
        </section>
      ))}
      {open && (
        <DetailSheet
          title={copy[open].question}
          subtitle={copy[open].source}
          onClose={() => setOpen(null)}
          size="full"
        >
          <div className="ui-prd-vis ui-prd-vis-full">{body[open](true)}</div>
          <p className="ui-prd-vis-words">{text[open]}</p>
        </DetailSheet>
      )}
    </div>
  );
}
