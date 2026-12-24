import type { KeyboardEvent } from "react";
import { PRD_COPY, PRD_STATUS_LABEL } from "@/config/prd-copy";
import { rotorelief } from "@/lib/prd/rotorelief";
import type { PrdPageData } from "@/lib/prd/page-data";

/**
 * "How far along is this?" One ring per phase from the centre outwards, one
 * arc per item (redesign PRD 9A). It moves nothing: there is no animation to
 * switch off. Its text equivalent is the label on the drawing (the counts) and
 * the checklist beside it (each item's status).
 */
export function PrdRotorelief({
  data,
  size = 280,
  onSelect,
}: {
  data: Pick<PrdPageData, "phases" | "counts" | "verified">;
  size?: number;
  onSelect?: (itemId: string) => void;
}) {
  const disc = rotorelief(data.phases, { size });
  const c = disc.size / 2;
  const titles = new Map(
    data.phases.flatMap((p) => p.items.map((i) => [i.id, `${i.id} ${i.title}`] as const)),
  );
  return (
    <svg
      className="ui-prd-ring"
      viewBox={`0 0 ${disc.size} ${disc.size}`}
      // An image has no parts to reach; a group lets each arc be one.
      role={onSelect ? "group" : "img"}
      aria-label={PRD_COPY.ringSummary(data.counts)}
    >
      <path
        d={disc.spiral}
        fill="none"
        stroke="var(--border-default)"
        strokeWidth={1}
        aria-hidden="true"
      />
      {disc.rings.map((ring) =>
        ring.arcs.map((arc) => (
          <path
            key={arc.id}
            d={arc.d}
            strokeWidth={disc.stroke}
            className={`ui-prd-arc ui-prd-arc-${arc.status}`}
            {...(onSelect
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": `${titles.get(arc.id) ?? arc.id}: ${PRD_STATUS_LABEL[arc.status]}`,
                  onClick: () => onSelect(arc.id),
                  onKeyDown: (e: KeyboardEvent) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    onSelect(arc.id);
                  },
                }
              : {})}
          >
            <title>{titles.get(arc.id) ?? arc.id}</title>
          </path>
        )),
      )}
      <text x={c} y={c + 2} textAnchor="middle" className="ui-prd-ring-count">
        {data.verified}
        <tspan className="ui-prd-ring-total">{` / ${data.counts.total}`}</tspan>
      </text>
      <text x={c} y={c + 22} textAnchor="middle" className="ui-prd-ring-caption">
        {PRD_COPY.verified}
      </text>
    </svg>
  );
}
