"use client";

import { WhereFrom } from "@/components/ui/where-from";
import type { NumberSourceId } from "@/config/number-sources";
import { meterTone } from "@/lib/compute/page-now";
import { cn } from "@/lib/utils";

/** A labelled reading with its unit and a bar. Warns at 80% used. */
export function ComputeMeter({
  label,
  line,
  used,
  of,
  readAt,
}: {
  label: string;
  line: string | null;
  used: number | null;
  of: NumberSourceId;
  readAt: string | null;
}) {
  const tone = meterTone(used);
  const [lead, rest] = line ? splitLead(line) : [null, null];
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-center gap-1 text-xs text-text-tertiary">
        {label} <WhereFrom of={of} readAt={readAt} />
      </span>
      {lead ? (
        <span className="truncate text-sm text-text-secondary">
          <strong className="font-medium text-text-primary">{lead}</strong>
          {rest ? <span> {rest}</span> : null}
        </span>
      ) : (
        <span className="truncate text-sm text-text-tertiary">Not reported</span>
      )}
      <span
        className={cn("ui-mrow-bar", used === null && "ui-mrow-bar-missing")}
        role={used === null ? undefined : "meter"}
        aria-label={used === null ? undefined : `${label} used`}
        aria-valuemin={used === null ? undefined : 0}
        aria-valuemax={used === null ? undefined : 100}
        aria-valuenow={used === null ? undefined : Math.round(used * 100)}
      >
        {used !== null && (
          <span
            className={cn(
              "ui-mrow-bar-fill",
              tone === "warn" && "ui-mrow-bar-warn",
              tone === "bad" && "ui-mrow-bar-bad",
            )}
            style={{ inlineSize: `${Math.min(100, Math.max(2, Math.round(used * 100)))}%` }}
          />
        )}
      </span>
    </span>
  );
}

function splitLead(line: string): [string, string | null] {
  const of = line.indexOf(" of ");
  if (of > 0) return [line.slice(0, of), line.slice(of + 1)];
  const used = line.indexOf(" used of ");
  if (used > 0) return [line.slice(0, used + 5), line.slice(used + 6)];
  return [line, null];
}
