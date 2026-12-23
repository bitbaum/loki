import Link from "next/link";
import type { CapacitySummary } from "@/lib/compute/capacity";
import { List, ListRow } from "@/components/ui/list-row";
import { WhereFrom } from "@/components/ui/where-from";
import { Section } from "@/components/ui/section-heading";

/** The top of Compute: what works, what is out and until when, where work goes. */
export function CapacityNow({
  capacity: c,
  readAt,
}: {
  capacity: CapacitySummary;
  readAt: string;
}) {
  return (
    <Section title="AI capacity now" right={<WhereFrom of="capacity" readAt={readAt} />}>
      <dl className="ui-capacity">
        <div>
          <dt>Works</dt>
          <dd>
            {c.works.length
              ? c.works
                  .map(
                    (w) =>
                      `${w.tool} (${w.where.join(", ")}, ${w.left === null ? "share left not read" : `${Math.round(w.left * 100)}% left`})`,
                  )
                  .join(" · ")
              : "No AI tool can start now"}
          </dd>
        </div>
        <div>
          <dt>Out of limit</dt>
          <dd>
            {c.out.length
              ? c.out
                  .map(
                    (o) =>
                      `${o.tool} on ${o.where}, ${o.until ? `back ${o.until}` : "return not reported"}`,
                  )
                  .join(" · ")
              : "None"}
          </dd>
        </div>
        {c.off.length > 0 && (
          <div>
            <dt>Turned off</dt>
            <dd>
              {c.off.join(" · ")}. Loki uses {c.off.length === 1 ? "it" : "them"} only after you
              turn {c.off.length === 1 ? "it" : "them"} on under AI tools.
            </dd>
          </div>
        )}
        <div>
          <dt>Next job</dt>
          <dd>{c.next}</dd>
        </div>
        {c.local.map((l) => (
          <div key={l.machine}>
            <dt>Local models</dt>
            <dd>
              {l.machine}: {l.models.join(", ")}
            </dd>
          </div>
        ))}
      </dl>
      {c.advice.length > 0 && (
        <details className="ui-compute-limits" data-capacity-advice>
          <summary>Capacity is low: {c.advice.length} ways to add more</summary>
          <List aria-label="Ways to add capacity">
            {c.advice.map((a) => (
              <ListRow
                key={a.label}
                title={a.label}
                secondary={a.text}
                href={a.href}
                external={a.external}
                chevron
              />
            ))}
          </List>
          <p className="ui-home-none">
            Nothing that costs money starts without your yes.{" "}
            <Link href="/settings#agent" className="underline underline-offset-2">
              What happens when a tool runs out
            </Link>
          </p>
        </details>
      )}
    </Section>
  );
}
