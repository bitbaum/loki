"use client";

import { useState } from "react";
import { Maximize2 } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { WhereFrom } from "@/components/ui/where-from";
import { PRD_COPY, PRD_STATUS_LABEL } from "@/config/prd-copy";
import type { PrdPageData } from "@/lib/prd/page-data";
import { PRD_STATUSES } from "@/lib/prd/status";
import { PrdRotorelief } from "./PrdRotorelief";

/** How far along the plan is: the ring, its legend, and what is out and tried. */
export function PrdProgressCard({
  data,
  onSelect,
}: {
  data: PrdPageData;
  onSelect: (id: string) => void;
}) {
  const [ringFull, setRingFull] = useState(false);
  return (
    <section className="ui-prd-card ui-prd-progress" aria-label={PRD_COPY.ringLabel}>
      <div className="ui-prd-vis-head">
        <p className="ui-prd-kicker">
          {PRD_COPY.ringQuestion} <WhereFrom of="prd-counts" readAt={data.readAt} />
        </p>
        <button
          type="button"
          className="ui-prd-vis-open"
          aria-label={PRD_COPY.visuals.openFull(PRD_COPY.ringQuestion)}
          onClick={() => setRingFull(true)}
        >
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="ui-prd-ring-wrap">
        <PrdRotorelief data={data} onSelect={onSelect} />
      </div>
      {ringFull && (
        <DetailSheet
          title={PRD_COPY.ringQuestion}
          subtitle={PRD_COPY.ringSummary(data.counts)}
          onClose={() => setRingFull(false)}
          size="full"
        >
          <div className="ui-prd-ring-full">
            <PrdRotorelief
              data={data}
              size={560}
              onSelect={(id) => {
                setRingFull(false);
                onSelect(id);
              }}
            />
          </div>
        </DetailSheet>
      )}
      <ul className="ui-prd-legend">
        {PRD_STATUSES.map((status) => (
          <li key={status}>
            <span className={`ui-prd-swatch ui-prd-swatch-${status}`} aria-hidden="true" />
            {PRD_STATUS_LABEL[status]}
            <span className="ui-prd-legend-count">{data.counts[status]}</span>
          </li>
        ))}
      </ul>
      {data.inProduction !== undefined && (
        <p className="ui-prd-note">
          {PRD_COPY.inProduction(data.inProduction, data.counts.live, data.counts.total)}
        </p>
      )}
      <p className="ui-prd-note">{PRD_COPY.verifiedMeans}</p>
      <p className="ui-prd-note">{PRD_COPY.ringMeans}</p>
    </section>
  );
}
