"use client";

import { useMemo, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { MarkdownText } from "@/components/ui/markdown-text";
import { PRD_COPY, PRD_FILTER_LABEL, PRD_STATUS_LABEL } from "@/config/prd-copy";
import { agoLabel } from "@/lib/agent/fact-utils";
import type { PrdPageData, PrdPageItem } from "@/lib/prd/page-data";
import type { PrdSessionReport } from "@/lib/prd/sessions";
import { matchesFilter, PRD_STATUSES, type PrdChip, type PrdFilter } from "@/lib/prd/status";
import { cn } from "@/lib/utils";
import { PrdRotorelief } from "./PrdRotorelief";
import { PrdDocument } from "./PrdDocument";

const FILTERS: PrdFilter[] = ["all", "open", "needs-proof", "held"];

function StatusMark({ status }: { status: PrdPageItem["status"] }) {
  return (
    <span className={`ui-prd-mark ui-prd-mark-${status}`} aria-hidden="true">
      {(status === "verified" || status === "live") && <Check />}
    </span>
  );
}

function Chip({ chip }: { chip: PrdChip }) {
  const className = cn("ui-prd-chip", !chip.met && "ui-prd-chip-missing");
  return chip.url ? (
    <a className={className} href={chip.url} target="_blank" rel="noreferrer">
      {chip.label}
    </a>
  ) : (
    <span className={className}>{chip.label}</span>
  );
}

function SessionReport({ report }: { report: PrdSessionReport }) {
  const copy = PRD_COPY.report;
  const ago = agoLabel(report.updatedAt);
  const [whole, setWhole] = useState(false);
  const facts: Array<[string, string | null]> = [
    [copy.did, report.done],
    [copy.next, report.next],
    [copy.tests, report.tests],
    [copy.commit, report.commit],
  ];
  return (
    <div className="ui-prd-report">
      <p className="ui-prd-report-head">
        <span className={`ui-prd-report-state ui-prd-report-state-${report.state}`}>
          {copy.state[report.state]}
        </span>
        <span className="ui-prd-report-meta">
          {[
            report.tab,
            report.aiTool,
            ago ? copy.wrote(ago) : copy.neverWrote,
            report.state === "held" ? report.heldReason : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </p>
      <dl className={cn("ui-prd-report-facts", !whole && "ui-prd-report-short")}>
        {facts.map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {facts.some(([, value]) => (value?.length ?? 0) > 140) && (
        <button
          type="button"
          className="ui-prd-report-toggle"
          aria-expanded={whole}
          onClick={() => setWhole((v) => !v)}
        >
          {whole ? copy.showLess : copy.showAll}
        </button>
      )}
    </div>
  );
}

function ItemSheet({ item, onClose }: { item: PrdPageItem; onClose: () => void }) {
  const copy = PRD_COPY.item;
  const facts: Array<[string, string | null]> = [
    [copy.needs, item.sections.length > 0 ? item.sections.join(", ") : null],
    [copy.mockups, item.mockups],
    [copy.tests, item.tests],
    [copy.stop, item.stop],
  ];
  const session = item.session;
  return (
    <DetailSheet
      title={`${item.id} · ${item.title}`}
      subtitle={PRD_STATUS_LABEL[item.status]}
      onClose={onClose}
      size="lg"
    >
      <div className="ui-prd-sheet">
        <section>
          <h3 className="ui-prd-sheet-heading">{copy.why}</h3>
          <p className="ui-prd-sheet-text">{item.reason}</p>
        </section>
        <section>
          <h3 className="ui-prd-sheet-heading">{copy.evidence}</h3>
          {item.chips.length > 0 ? (
            <div className="ui-prd-chips">
              {item.chips.map((chip) => (
                <Chip key={`${chip.kind}-${chip.label}`} chip={chip} />
              ))}
            </div>
          ) : (
            <p className="ui-prd-sheet-text">{copy.noEvidence}</p>
          )}
        </section>
        {session && (
          <section>
            <h3 className="ui-prd-sheet-heading">{copy.session}</h3>
            <p className="ui-prd-sheet-text">
              {[session.aiTool, session.model, session.machine].filter(Boolean).join(" · ")}
            </p>
          </section>
        )}
        <section>
          <h3 className="ui-prd-sheet-heading">{copy.plan}</h3>
          {item.body ? (
            <div className="ui-prd-sheet-plan">
              <MarkdownText text={item.body} />
            </div>
          ) : (
            <p className="ui-prd-sheet-text">{copy.noPlan}</p>
          )}
        </section>
        <dl className="ui-prd-facts">
          {facts
            .filter((fact): fact is [string, string] => fact[1] !== null)
            .map(([label, value]) => (
              <div key={label} className="ui-prd-fact">
                <dt>{label}</dt>
                <dd>
                  <MarkdownText text={value} />
                </dd>
              </div>
            ))}
        </dl>
      </div>
    </DetailSheet>
  );
}

/**
 * A project's PRD as a checklist whose every status comes from evidence
 * (redesign PRD 9A). Presentational: it is given the data and holds only what
 * the person chose on the page (the filter, the item opened).
 */
export function PrdView({
  data,
  projectId,
}: {
  data: PrdPageData;
  /** The project, for reading the PRD's sections. Absent in a fixture. */
  projectId?: string;
}) {
  const [filter, setFilter] = useState<PrdFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const items = useMemo(() => data.phases.flatMap((p) => p.items), [data.phases]);
  const open = openId ? (items.find((i) => i.id === openId) ?? null) : null;
  const next = data.nextItemId ? (items.find((i) => i.id === data.nextItemId) ?? null) : null;
  const build = items.filter((i) => i.track === "build").length;
  const working = items.find((i) => i.session && i.status === "in-progress") ?? null;
  const nothingBuilt = data.counts["not-started"] === data.counts.total;

  return (
    <div className="ui-prd">
      <header className="ui-prd-head">
        <div className="ui-prd-title-row">
          <h2 className="ui-prd-title">{data.title ?? data.slug}</h2>
          {data.version && (
            <span className="ui-prd-version">
              {/* The date with its time: a PRD can change several times in an
                  evening, and the time is what tells two versions apart. */}
              {[PRD_COPY.version(data.version), data.versionWhen].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>
        <p className="ui-prd-sub">
          {[
            PRD_COPY.readFrom(data.file),
            PRD_COPY.count.summary(build, items.length - build),
            nothingBuilt
              ? PRD_COPY.count.nothingBuilt
              : PRD_COPY.count.ofVerified(data.verified, data.counts.total),
          ].join(" · ")}
        </p>
        {projectId && data.sections.length > 0 && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11 self-start"
            onClick={() => setReading(true)}
          >
            {PRD_COPY.document.open}
          </button>
        )}
      </header>
      {reading && projectId && (
        <PrdDocument
          projectId={projectId}
          sections={data.sections}
          onClose={() => setReading(false)}
        />
      )}

      <div className="ui-prd-grid">
        <section className="ui-prd-card ui-prd-progress" aria-label={PRD_COPY.ringLabel}>
          <p className="ui-prd-kicker">{PRD_COPY.ringQuestion}</p>
          <div className="ui-prd-ring-wrap">
            <PrdRotorelief data={data} onSelect={setOpenId} />
          </div>
          <ul className="ui-prd-legend">
            {PRD_STATUSES.map((status) => (
              <li key={status}>
                <span className={`ui-prd-swatch ui-prd-swatch-${status}`} aria-hidden="true" />
                {PRD_STATUS_LABEL[status]}
                <span className="ui-prd-legend-count">{data.counts[status]}</span>
              </li>
            ))}
          </ul>
          <p className="ui-prd-note">{PRD_COPY.verifiedMeans}</p>
          <p className="ui-prd-note">{PRD_COPY.ringMeans}</p>
        </section>

        <div className="ui-prd-side">
          {(working || next) && (
            <button
              type="button"
              className="ui-prd-card ui-prd-now"
              onClick={() => setOpenId((working ?? next)?.id ?? null)}
            >
              <span className="ui-prd-kicker">
                {working ? PRD_STATUS_LABEL["in-progress"] : PRD_COPY.next}
              </span>
              <span className="ui-prd-now-title">
                <span className="ui-prd-id">{(working ?? next)?.id}</span>
                {(working ?? next)?.title}
              </span>
              {working?.session && (
                <span className="ui-prd-now-meta">
                  {[working.session.aiTool, working.session.machine].filter(Boolean).join(" · ")}
                </span>
              )}
              <ChevronRight className="ui-prd-now-chevron" aria-hidden="true" />
            </button>
          )}
          {!working && !next && <p className="ui-prd-card ui-prd-note">{PRD_COPY.nothingNext}</p>}

          {data.reports.length > 0 && (
            <section className="ui-prd-card ui-prd-reports" aria-label={PRD_COPY.report.title}>
              <h3 className="ui-prd-kicker">{PRD_COPY.report.title}</h3>
              <p className="ui-prd-note">{PRD_COPY.report.notChecked}</p>
              <SessionReport report={data.reports[0]} />
              {data.reports.length > 1 && (
                <details className="ui-prd-report-more">
                  <summary>{PRD_COPY.report.more(data.reports.length - 1)}</summary>
                  {data.reports.slice(1).map((report) => (
                    <SessionReport key={report.tab} report={report} />
                  ))}
                </details>
              )}
            </section>
          )}

          {data.statusLists.map((list) => (
            <section
              key={`${list.branch}:${list.set}`}
              className="ui-prd-card ui-prd-reports"
              aria-label={PRD_COPY.statusList.title}
            >
              <h3 className="ui-prd-kicker">{PRD_COPY.statusList.title}</h3>
              <p className="ui-prd-note">
                {PRD_COPY.statusList.notChecked} {PRD_COPY.statusList.from(list.branch)}.
              </p>
              <details className="ui-prd-report-more">
                <summary>{PRD_COPY.statusList.open}</summary>
                <MarkdownText text={list.text} className="ui-prd-doc" />
              </details>
            </section>
          ))}

          <section className="ui-prd-card ui-prd-list" aria-label={PRD_COPY.checklist}>
            <div className="ui-prd-list-head">
              <h3 className="ui-prd-list-title">{PRD_COPY.checklist}</h3>
              <span className="ui-prd-list-count">{PRD_COPY.count.items(data.counts.total)}</span>
              <div className="ui-prd-filters" role="group" aria-label={PRD_COPY.checklist}>
                {FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={filter === f}
                    className={cn("ui-prd-filter", filter === f && "ui-prd-filter-active")}
                    onClick={() => setFilter(f)}
                  >
                    {PRD_FILTER_LABEL[f]}
                  </button>
                ))}
              </div>
            </div>
            {data.phases.map((phase) => {
              const shown = phase.items.filter((i) => matchesFilter(i.status, filter));
              if (shown.length === 0) return null;
              return (
                <div key={phase.key}>
                  <div className="ui-prd-phase">
                    <span>{phase.label}</span>
                    <span className="ui-prd-phase-count">
                      {PRD_COPY.count.ofVerified(phase.verified, phase.items.length)}
                    </span>
                  </div>
                  <ul>
                    {shown.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="ui-prd-row"
                          onClick={() => setOpenId(item.id)}
                        >
                          <StatusMark status={item.status} />
                          <span className="ui-prd-id">{item.id}</span>
                          <span className="ui-prd-row-text">
                            <span className="ui-prd-row-title">{item.title}</span>
                            <span className="ui-prd-row-status">
                              {PRD_STATUS_LABEL[item.status]}
                            </span>
                          </span>
                          <span className="ui-prd-row-chips">
                            {item.chips.slice(0, 3).map((chip) => (
                              <span
                                key={`${chip.kind}-${chip.label}`}
                                className={cn("ui-prd-chip", !chip.met && "ui-prd-chip-missing")}
                              >
                                {chip.label}
                              </span>
                            ))}
                          </span>
                          <ChevronRight className="ui-prd-row-chevron" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        </div>
      </div>

      {data.problems.length > 0 && (
        <section className="ui-prd-card ui-prd-problems">
          <h3 className="ui-prd-kicker">{PRD_COPY.problems}</h3>
          <ul>
            {data.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </section>
      )}

      {open && <ItemSheet item={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}
