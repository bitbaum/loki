"use client";

import type { AnalysisResponse } from "@/app/api/compute/analysis/route";
import { WhereFrom } from "@/components/ui/where-from";
import { SPEED_COPY as C } from "@/config/speed";
import { span } from "@/lib/analyzer/findings";

/** What it cost, worst first, each with its fix; nothing while there is none. */
export function Findings({
  of: findings,
  heading = true,
}: {
  of: AnalysisResponse["waits"];
  /** Off where the part it stands in has its own heading. */
  heading?: boolean;
}) {
  if (findings.length === 0) return null;
  return (
    <section aria-label={C.findings}>
      {heading && (
        <h2 className="ui-mgroup-title">
          {C.findings} <WhereFrom of="speed-finding" />
        </h2>
      )}
      <ol className="mt-3 flex flex-col gap-2">
        {findings.map((f) => (
          <li key={f.id + f.headline} className="ui-card-shell p-4 text-sm" data-finding={f.id}>
            <div className="flex items-start justify-between gap-3">
              <p className="font-medium">{f.headline}</p>
              {f.lostSeconds !== null && (
                <p className="shrink-0 tabular-nums text-text-secondary">{span(f.lostSeconds)}</p>
              )}
            </div>
            <p className="mt-2">
              <span className="text-text-secondary">{C.fix} </span>
              {f.fix}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer text-text-secondary">{C.why}</summary>
              <p className="mt-2 text-text-secondary">{f.detail}</p>
              {f.changes.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1">
                  {f.changes.map((c) => (
                    <li key={c.number}>
                      <a
                        className="underline underline-offset-2"
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        #{c.number}
                      </a>{" "}
                      <span className="text-text-secondary">{c.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
