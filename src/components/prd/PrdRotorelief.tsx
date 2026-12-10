import { PRD_COPY } from "@/config/prd-copy";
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
  return (
    <svg
      className="ui-prd-ring"
      viewBox={`0 0 ${disc.size} ${disc.size}`}
      role="img"
      aria-label={PRD_COPY.ringSummary(data.counts)}
    >
      {disc.rings.map((ring) =>
        ring.arcs.map((arc) => (
          <path
            key={arc.id}
            d={arc.d}
            strokeWidth={disc.stroke}
            className={`ui-prd-arc ui-prd-arc-${arc.status}`}
            onClick={onSelect ? () => onSelect(arc.id) : undefined}
          >
            <title>{arc.id}</title>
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
