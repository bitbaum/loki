import { Section } from "@/components/ui/section-heading";
import { WhereFrom } from "@/components/ui/where-from";
import type { MachinesResponse } from "@/app/api/machines/route";

/** Each live product's share of the server: its limits, and the swap it holds. */
export function LiveProducts({
  swap,
  limits,
  readAt,
}: {
  /** When the server last reported. */
  readAt: string | null;
  swap: NonNullable<MachinesResponse["productSwap"]>;
  limits: MachinesResponse["productLimits"];
}) {
  if (!swap.length && !limits.length) return null;
  const held = [...swap].sort((a, b) => (b.swapMb ?? -1) - (a.swapMb ?? -1));
  return (
    <Section title="Swap by product" right={<WhereFrom of="product-swap" readAt={readAt} />}>
      {held.length > 0 ? (
        <dl className="ui-compute-table">
          {held.map((row) => (
            <div key={row.unit}>
              <dt>{row.unit}</dt>
              <dd>
                {row.swapMb === null ? "Not reported" : `${row.swapMb} MB`}
                {row.grewMb ? ` · grew by ${row.grewMb} MB in the last six hours` : ""}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="ui-home-none">Loki Cloud has not reported swap by product yet.</p>
      )}
      {limits.length > 0 && (
        <details className="ui-compute-limits">
          <summary>The most each may use</summary>
          <p className="ui-trace-meta">
            Set for each product <WhereFrom of="product-limits" />
          </p>
          <dl className="ui-compute-table">
            {limits.map((row) => (
              <div key={row.unit}>
                <dt>{row.unit}</dt>
                <dd>
                  {row.memoryMax} memory · {row.cpuQuota} CPU
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </Section>
  );
}
