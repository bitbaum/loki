import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PRD_CHANGE_COPY, PRD_COPY } from "@/config/prd-copy";
import { agoLabel } from "@/lib/agent/fact-utils";
import type { BuildingNow } from "@/lib/prd/at-a-glance";
import type { QueueEntry } from "@/lib/prd/queue";

/**
 * The top of a PRD, answered without a click (R50): every session that builds
 * an item with its real state, what waits and why, and what comes next. Each
 * line opens its item; a session also opens its own terminal.
 */
export function PrdAtAGlance({
  building,
  version = null,
  held,
  next,
  queue,
  onOpen,
  pauseAll = null,
}: {
  building: BuildingNow[];
  /** The PRD's version now. */
  version?: string | null;
  held: Array<{ id: string; title: string; why: string }>;
  next: QueueEntry | null;
  /** Everything that waits to be built, in its order (R53). */
  queue: QueueEntry[];
  onOpen: (id: string) => void;
  /** "Pause the whole build", for someone who may steer it. */
  pauseAll?: ReactNode;
}) {
  const copy = PRD_COPY.glance;
  return (
    <>
      {building.length > 0 && (
        <section className="ui-prd-card" aria-label={copy.building(building.length)}>
          <h3 className="ui-prd-kicker px-4 pt-3">{copy.building(building.length)}</h3>
          <ul>
            {building.map((b) => {
              const ago = agoLabel(b.since);
              return (
                <li key={b.id} className="ui-prd-building" data-state={b.state}>
                  <button
                    type="button"
                    className="ui-prd-building-item"
                    onClick={() => onOpen(b.id)}
                  >
                    <span className="ui-prd-now-title">
                      <span className="ui-prd-id">{b.id}</span>
                      <span className="min-w-0">{b.title}</span>
                    </span>
                    <span className="ui-prd-now-meta">
                      <span className={`ui-prd-building-state ui-prd-building-${b.state}`}>
                        {copy.state[b.state]}
                      </span>
                      {["", b.who, ago ? copy.last(ago) : copy.never]
                        .filter((part, i) => i === 0 || part)
                        .join(" · ")}
                    </span>
                    {b.state === "disconnected" && (
                      <span className="ui-prd-now-meta">{copy.move}</span>
                    )}
                    {b.startedFrom && version && (
                      <span className="ui-prd-now-meta">{copy.older(b.startedFrom, version)}</span>
                    )}
                  </button>
                  <Link href={b.href} className="ui-link-muted min-h-11 shrink-0">
                    {copy.openSession}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {pauseAll}
      {held.length > 0 && (
        <section className="ui-prd-card" aria-label={copy.held(held.length)}>
          <h3 className="ui-prd-kicker px-4 pt-3">{copy.held(held.length)}</h3>
          <ul>
            {held.map((h) => (
              <li key={h.id} className="ui-prd-building" data-state="held">
                <button type="button" className="ui-prd-building-item" onClick={() => onOpen(h.id)}>
                  <span className="ui-prd-now-title">
                    <span className="ui-prd-id">{h.id}</span>
                    <span className="min-w-0">{h.title}</span>
                  </span>
                  <span className="ui-prd-now-meta">{h.why}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {next && (
        <button type="button" className="ui-prd-card ui-prd-now" onClick={() => onOpen(next.id)}>
          <span className="ui-prd-kicker">{PRD_COPY.next}</span>
          <span className="ui-prd-now-title">
            <span className="ui-prd-id">{next.id}</span>
            {next.title}
          </span>
          <span className="ui-prd-now-meta">{next.reason}</span>
          <ChevronRight className="ui-prd-now-chevron" aria-hidden="true" />
        </button>
      )}
      {queue.length > 1 && (
        <details className="ui-prd-card" data-prd-queue>
          <summary className="ui-prd-kicker flex min-h-11 cursor-pointer items-center px-4">
            {PRD_CHANGE_COPY.order.queue(queue.length)}
          </summary>
          <ol className="max-h-96 overflow-y-auto">
            {queue.map((q) => (
              <li key={q.id} className="ui-prd-building" data-choice={q.choice?.kind}>
                <button type="button" className="ui-prd-building-item" onClick={() => onOpen(q.id)}>
                  <span className="ui-prd-now-title">
                    <span className="ui-prd-id">{q.id}</span>
                    <span className="min-w-0">{q.title}</span>
                  </span>
                  <span className="ui-prd-now-meta">{q.reason}</span>
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
