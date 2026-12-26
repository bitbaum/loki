"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, ChevronRight, Maximize2 } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { MarkdownText } from "@/components/ui/markdown-text";
import { PRD_CHANGE_COPY, PRD_COPY, PRD_FILTER_LABEL, PRD_STATUS_LABEL } from "@/config/prd-copy";
import { agoLabel } from "@/lib/agent/fact-utils";
import type { PrdPageData, PrdPageItem } from "@/lib/prd/page-data";
import { PAUSED_BY_OWNER, type PrdSessionReport } from "@/lib/prd/sessions";
import { aiToolsOnPage } from "@/lib/prd/visuals";
import { handoverPlan } from "@/lib/prd/handover";
import { buildingNow, heldNow, sessionHref } from "@/lib/prd/at-a-glance";
import { builtLine } from "@/lib/prd/progress";
import { findCited } from "@/lib/prd/sections";
import { formatViewerDateTime } from "@/lib/dates";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { PrdAsk } from "./PrdAsk";
import { PrdAtAGlance } from "./PrdAtAGlance";
import { PrdHandover } from "./PrdHandover";
import { PrdVisuals } from "./PrdVisuals";
import { ItemProof } from "@/components/control-view/ItemProof";
import { PrdCompose } from "./PrdCompose";
import { canControl } from "@/lib/prd/controls";
import { PrdPauseAll, PrdSessionControls } from "./PrdSessionControls";
import { PrdProposals } from "./PrdProposals";
import { PrdShipped } from "./PrdShipped";
import { PrdSuggestions } from "./PrdSuggestions";
import { PRD_WORDS_MAX } from "@/lib/prd/create";
import { acceptWords, suggestionKey } from "@/lib/prd/suggestions";
import { PrdVersions } from "./PrdVersions";
import { matchesFilter, PRD_STATUSES, type PrdChip, type PrdFilter } from "@/lib/prd/status";
import { cn } from "@/lib/utils";
import { PrdRotorelief } from "./PrdRotorelief";
import { WhereFrom } from "@/components/ui/where-from";
import { ItemTrace } from "@/components/projects/WorkTrace";
import { PrdDocument } from "./PrdDocument";
import { postJson } from "@/lib/api/fetch";
import { WALK_COPY } from "@/config/walkthrough";
import dynamic from "next/dynamic";

// An item's screen is read and drawn when its sheet opens, not with the page.
const ItemChange = dynamic(() => import("./ItemChange").then((m) => m.ItemChange), {
  ssr: false,
});
const ItemScreen = dynamic(
  () => import("@/components/walkthrough/ItemScreen").then((m) => m.ItemScreen),
  { ssr: false },
);
import { WorkNotes } from "@/components/machines/WorkNotes";
import { prdItemCanStart, prdItemPrompt, prdItemSessionTitle } from "@/lib/prd/start";
import { itemBrief } from "@/lib/prd/item-brief";
import { PrdToolChoice, type PrdTool } from "./PrdToolChoice";
import type { QueueEntry } from "@/lib/prd/queue";
import { answerDecision, PrdDecisions } from "./PrdDecisions";
import { decisionWords, type OpenDecision } from "@/lib/prd/decided";
import { AddItem, ItemArrange, ItemBuilt, ItemOrder } from "./PrdOwnChanges";

/** What "Start a session for this item" needs to know about the PRD and the project. */
type PrdStart = {
  projectName: string;
  slug: string;
  version: string | null;
  versionWhen: string | null;
  walkSet: string | null;
  keptPrivate?: boolean;
};

const isBuilt = (status: PrdPageItem["status"]) =>
  status === "built" || status === "verified" || status === "live";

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

function SessionReport({
  report,
  control = false,
  paused = false,
}: {
  report: PrdSessionReport;
  /** The viewer may steer this project's sessions: show the controls. */
  control?: boolean;
  /** Its owner has paused the build it runs. */
  paused?: boolean;
}) {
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
            report.title ?? report.tab,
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
      {/* Watch, a note, ask it to stop: the same on a phone and a computer,
          wherever the session runs (redesign PRD 0A.5). */}
      {control && canControl(report.state) && (
        <PrdSessionControls
          tab={report.tab}
          channel={report.channel}
          href={sessionHref(report)}
          paused={paused}
          canPause={Boolean(report.builds)}
        />
      )}
    </div>
  );
}

/**
 * "Start a session for this item": one session, in the project's tab, told
 * to build this item and marked as a PRD build, so Loki resumes it if it
 * stalls (redesign PRD 0A, 9A, R5.2). Offered only while nothing is linked
 * to the item, and only to someone who may start work on the project.
 */
function StartItem({ item, start }: { item: PrdPageItem; start: PrdStart }) {
  const copy = PRD_COPY.start;
  const [brief, setBrief] = useState("");
  const [tool, setTool] = useState<PrdTool>(null);
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "starting" }
    | { kind: "started"; openUrl: string | null }
    | { kind: "failed"; why: string }
  >({ kind: "idle" });
  const begin = async () => {
    setState({ kind: "starting" });
    try {
      const res = await postJson("/api/control/tab-inject", {
        tab: start.projectName,
        ...(tool
          ? { prdAgent: tool.agent, prdMachine: tool.channel, model: tool.model ?? undefined }
          : {}),
        prompt: prdItemPrompt({
          slug: start.slug,
          version: start.version,
          versionWhen: start.versionWhen,
          item,
          walkSet: start.walkSet,
          keptPrivate: start.keptPrivate,
          brief: [brief, itemBrief(item, start.keptPrivate)].filter(Boolean).join("\n\n"),
        }),
        title: prdItemSessionTitle(item),
        prd: {
          slug: start.slug,
          item: item.id,
          ...(start.version ? { version: start.version } : {}),
        },
      });
      const body = (await res.json().catch(() => null)) as {
        openUrl?: string;
        error?: string;
      } | null;
      if (!res.ok) return setState({ kind: "failed", why: body?.error ?? copy.failed });
      setState({ kind: "started", openUrl: body?.openUrl ?? null });
    } catch {
      setState({ kind: "failed", why: copy.failed });
    }
  };
  if (state.kind === "started") {
    return (
      <p className="ui-prd-sheet-text" role="status">
        {copy.started}{" "}
        {state.openUrl && (
          <a href={state.openUrl} className="ui-btn-secondary min-h-11">
            {copy.open}
          </a>
        )}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <WorkNotes project={start.slug} item={item.id} title={item.title} select={setBrief} />
      {brief && (
        <section>
          <h3>{copy.included}</h3>
          <p className="whitespace-pre-wrap break-words">{brief}</p>
          <button className="ui-btn-secondary" onClick={() => setBrief("")}>
            {copy.removeNote}
          </button>
        </section>
      )}
      <PrdToolChoice
        project={start.projectName}
        value={tool}
        onChange={setTool}
        auto={PRD_COPY.tool.autoWrites}
        disabled={state.kind === "starting"}
      />
      <button
        type="button"
        className="ui-btn-primary min-h-11 self-start"
        onClick={() => void begin()}
        disabled={state.kind === "starting"}
      >
        {state.kind === "starting"
          ? copy.starting
          : item.session?.disconnected
            ? copy.elsewhere
            : copy.button}
      </button>
      <p className="ui-prd-note">{copy.means}</p>
      {state.kind === "failed" && (
        <p className="ui-prd-sheet-text text-status-warning" role="alert">
          {state.why}
        </p>
      )}
    </div>
  );
}

/** Merged at least: from then on it can be seen on the live site. */
const hasShipped = (item: PrdPageItem) =>
  item.status === "built" || item.status === "verified" || item.status === "live";

function ItemSheet({
  item,
  at,
  queued,
  onClose,
  start,
  screenOf,
  onChanged,
  onRead,
  sections,
}: {
  item: PrdPageItem;
  /** Where it stands in its phase, for Move up and Move down. */
  at: "first" | "last" | "only" | "between";
  /** Its place in the order; null once work is linked to it. */
  queued: QueueEntry | null;
  onClose: () => void;
  start: PrdStart | null;
  /** Reload the PRD after the item was changed by a comment. */
  onChanged?: () => void;
  /** Read the PRD at the section the item is written in. */
  onRead: (section: number, part?: string) => void;
  /** The PRD's sections, for opening the ones the item cites. */
  sections: PrdPageData["sections"];
  /** Where the item's screen is read from: the project and the PRD's slug. */
  screenOf: { projectId: string; slug: string } | null;
}) {
  const copy = PRD_COPY.item;
  const facts: Array<[string, string | null]> = [
    // A phase is on the heading; "next (right after R85)" says more than "Next".
    [copy.when, /^\d+$/.test(item.phase) ? null : item.phase],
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
        {screenOf && start && onChanged && (hasShipped(item) || item.brokenLive) && (
          <ItemProof key={item.id} {...screenOf} item={item} onChecked={onChanged} />
        )}
        {screenOf && (
          <ItemTrace
            projectId={screenOf.projectId}
            slug={screenOf.slug}
            item={item.id}
            onRead={onRead}
          />
        )}
        {screenOf && (
          <ItemScreen projectId={screenOf.projectId} slug={screenOf.slug} item={item.id} />
        )}
        {screenOf && start && onChanged && queued && (
          <ItemOrder key={item.id} {...screenOf} entry={queued} onChanged={onChanged} />
        )}
        {screenOf && start && onChanged && !hasShipped(item) && (
          <ItemBuilt key={`built:${item.id}`} {...screenOf} item={item.id} onChanged={onChanged} />
        )}
        {screenOf && start && onChanged && (
          <section>
            <ItemChange
              key={item.id}
              projectId={screenOf.projectId}
              slug={screenOf.slug}
              item={item.id}
              yourChanges={item.yourChanges ?? []}
              onChanged={onChanged}
            />
            <ItemArrange
              projectId={screenOf.projectId}
              slug={screenOf.slug}
              item={item.id}
              first={at === "only" || at === "first"}
              last={at === "only" || at === "last"}
              onChanged={onChanged}
              onRemoved={() => {
                onChanged();
                onClose();
              }}
            />
          </section>
        )}
        {start && !prdItemCanStart(item.status, item.session?.disconnected) && (
          <WorkNotes key={item.id} project={start.slug} item={item.id} title={item.title} />
        )}
        {start && prdItemCanStart(item.status, item.session?.disconnected) && (
          <section>
            <StartItem key={item.id} item={item} start={start} />
          </section>
        )}
        {session && (
          <section>
            <h3 className="ui-prd-sheet-heading">{copy.session}</h3>
            <p className="ui-prd-sheet-text">
              {[
                session.title,
                session.aiTool,
                session.model,
                session.machine,
                session.step ? PRD_COPY.glance.step(session.step) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <Link href={sessionHref(session)} className="ui-btn-secondary min-h-11 self-start">
              {PRD_COPY.glance.openSession}
            </Link>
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
          {item.sections.length > 0 && (
            <div className="ui-prd-fact">
              <dt>{copy.needs}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {item.sections.map((cited, i) => {
                  const at = screenOf ? findCited(sections, cited) : null;
                  return at ? (
                    <button
                      key={i}
                      type="button"
                      className="ui-btn-secondary min-h-11"
                      aria-label={copy.readSection(cited)}
                      onClick={() => onRead(at.section, at.part)}
                    >
                      {cited}
                    </button>
                  ) : (
                    <span key={i}>{cited}</span>
                  );
                })}
              </dd>
            </div>
          )}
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
        {screenOf && <PrdAsk projectId={screenOf.projectId} slug={screenOf.slug} item={item.id} />}
      </div>
    </DetailSheet>
  );
}

/** Where an item stands among the items of its phase. */
function standsAt(phases: PrdPageData["phases"], id: string) {
  const items = phases.find((p) => p.items.some((i) => i.id === id))?.items ?? [];
  if (items.length < 2) return "only";
  return items[0]!.id === id ? "first" : items.at(-1)!.id === id ? "last" : "between";
}

/**
 * A project's PRD as a checklist whose every status comes from evidence
 * (redesign PRD 9A). Presentational: it is given the data and holds only what
 * the person chose on the page (the filter, the item opened).
 */
export function PrdView({
  data,
  projectId,
  startIn = null,
  onChanged,
}: {
  data: PrdPageData;
  /** Reload the data after an item was changed by a comment. */
  onChanged?: () => void;
  /** The project, for reading the PRD's sections. Absent in a fixture. */
  projectId?: string;
  /** The project's tab name, when the viewer may start work on it. */
  startIn?: string | null;
}) {
  const [filter, setFilter] = useState<PrdFilter>("all");
  // One phase, or all of them (redesign PRD 9A.1: filter by phase).
  const [phaseKey, setPhaseKey] = useState<string>("all");
  // One AI tool's sessions, or all (9A.1: filter by AI tool).
  const [tool, setTool] = useState<string>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  // The PRD to read, open at one of its sections; null: closed.
  const [reading, setReading] = useState<{
    section?: number;
    part?: string;
    version?: string;
  } | null>(null);
  const [ringFull, setRingFull] = useState(false);
  // Changing the PRD: for the whole of it, or the section being read (R5.7).
  const [changing, setChanging] = useState<{
    section: string | null;
    words?: string;
    /** The build's suggestion this change accepts. */
    suggestion?: string;
  } | null>(null);
  // A new item: from nothing, or from a decision that goes into the plan.
  const [adding, setAdding] = useState<true | OpenDecision | null>(null);
  const canEdit = Boolean(projectId && startIn && onChanged);

  const items = useMemo(() => data.phases.flatMap((p) => p.items), [data.phases]);
  const open = openId ? (items.find((i) => i.id === openId) ?? null) : null;
  const tools = useMemo(() => aiToolsOnPage(items), [items]);
  const plan = useMemo(() => handoverPlan(items), [items]);
  // The tabs whose build its owner has paused, as the builds' own runs record it.
  const pausedTabs = useMemo(
    () =>
      new Set(
        items
          .filter((i) => i.session?.heldReason === PAUSED_BY_OWNER)
          .map((i) => i.session!.tab.toLowerCase()),
      ),
    [items],
  );
  const next = data.queue.find((q) => q.id === data.nextItemId) ?? null;
  const build = items.filter((i) => i.track === "build").length;
  const building = useMemo(
    () => buildingNow(items, Date.parse(data.readAt), data.version),
    [items, data.readAt, data.version],
  );
  const held = useMemo(() => heldNow(items), [items]);
  const timeZone = useSessionTimeZone();
  const built = data.counts.built + data.counts.verified + data.counts.live;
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
              {[
                PRD_COPY.version(data.version),
                data.versionWhen,
                data.fileChangedAt
                  ? PRD_COPY.fileChanged(formatViewerDateTime(data.fileChangedAt, timeZone))
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </div>
        <p className="ui-prd-sub">
          {[
            PRD_COPY.readFrom(Boolean(data.private)),
            PRD_COPY.count.summary(build, items.length - build),
            nothingBuilt
              ? PRD_COPY.count.nothingBuilt
              : builtLine({ built, verified: data.verified, total: data.counts.total }),
            nothingBuilt ? null : `${Math.round((built / data.counts.total) * 100)}%`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <div className="flex flex-wrap gap-2">
          {projectId && data.sections.length > 0 && (
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() => setReading({})}
            >
              {PRD_COPY.document.open}
            </button>
          )}
          {projectId && (
            <Link
              href={`/projects/${projectId}/walkthrough?slug=${encodeURIComponent(data.slug)}`}
              className="ui-btn-secondary min-h-11"
              title={WALK_COPY.openWhy}
              data-open-walkthrough
            >
              {WALK_COPY.open}
            </Link>
          )}
          {startIn && (
            <button
              type="button"
              className="ui-btn-ghost min-h-11"
              onClick={() => setChanging({ section: null })}
            >
              {PRD_COPY.compose.changeButton}
            </button>
          )}
        </div>
      </header>
      {reading && projectId && (
        <PrdDocument
          projectId={projectId}
          slug={data.slug}
          sections={data.sections}
          startAt={reading.section}
          part={reading.part}
          version={reading.version}
          onClose={() => setReading(null)}
          onChange={
            startIn && !reading.version
              ? (section) => {
                  setReading(null);
                  setChanging({ section });
                }
              : undefined
          }
        />
      )}
      {changing && startIn && (
        <PrdCompose
          mode={{
            kind: "change",
            slug: data.slug,
            version: data.version,
            section: changing.section,
          }}
          tab={startIn}
          batchBranch={data.batchBranch}
          keptPrivate={Boolean(data.private)}
          startWords={changing.words}
          onSent={
            changing.suggestion && projectId
              ? () =>
                  void postJson(`/api/v1/projects/${projectId}/prd/suggestions`, {
                    slug: data.slug,
                    key: changing.suggestion,
                    answer: "accepted",
                  }).then(
                    () => onChanged?.(),
                    () => undefined,
                  )
              : undefined
          }
          onClose={() => setChanging(null)}
        />
      )}

      <div className="ui-prd-grid">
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
            <PrdRotorelief data={data} onSelect={setOpenId} />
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
                    setOpenId(id);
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

        <div className="ui-prd-side">
          {canEdit && projectId && onChanged && data.decided && (
            <PrdDecisions
              decisions={data.decided}
              projectId={projectId}
              slug={data.slug}
              onPut={setAdding}
              onChanged={onChanged}
            />
          )}
          {startIn && projectId && (
            <PrdProposals projectId={projectId} slug={data.slug} onChanged={onChanged} />
          )}
          {data.handover && projectId && (
            <PrdHandover
              projectId={projectId}
              slug={data.slug}
              version={data.version}
              handover={data.handover}
              tab={startIn}
              canStart={next !== null}
              onChanged={onChanged}
            />
          )}
          <PrdAtAGlance
            building={building}
            version={data.version}
            held={held}
            next={next}
            queue={data.queue}
            onOpen={setOpenId}
            pauseAll={
              startIn && building.some((b) => b.marked) ? (
                <PrdPauseAll
                  slug={data.slug}
                  project={startIn}
                  paused={false}
                  onChanged={onChanged}
                />
              ) : startIn && items.some((i) => i.session?.heldReason === PAUSED_BY_OWNER) ? (
                <PrdPauseAll slug={data.slug} project={startIn} paused onChanged={onChanged} />
              ) : null
            }
          />
          {projectId && <PrdAsk projectId={projectId} slug={data.slug} />}
          {building.length === 0 && held.length === 0 && !next && (
            <p className="ui-prd-card ui-prd-note">
              {data.queue.length > 0 ? PRD_COPY.allWait : PRD_COPY.nothingNext}
            </p>
          )}
          {/* What is set aside for the owner, and what waits on it (0A.2
              step 5): a held item does not stop the build. */}
          {plan.aside && (
            <p className="ui-prd-card ui-prd-note" role="status">
              {plan.aside}
            </p>
          )}

          {data.reports.length > 0 && (
            <section className="ui-prd-card ui-prd-reports" aria-label={PRD_COPY.report.title}>
              <h3 className="ui-prd-kicker">{PRD_COPY.report.title}</h3>
              <p className="ui-prd-note">{PRD_COPY.report.notChecked}</p>
              <SessionReport
                report={data.reports[0]}
                control={Boolean(startIn)}
                paused={pausedTabs.has(data.reports[0].tab.toLowerCase())}
              />
              {data.reports.length > 1 && (
                <details className="ui-prd-report-more">
                  <summary>{PRD_COPY.report.more(data.reports.length - 1)}</summary>
                  {data.reports.slice(1).map((report) => (
                    <SessionReport
                      key={report.tab}
                      report={report}
                      control={Boolean(startIn)}
                      paused={pausedTabs.has(report.tab.toLowerCase())}
                    />
                  ))}
                </details>
              )}
            </section>
          )}

          {data.shipped && <PrdShipped shipped={data.shipped} />}

          <PrdVersions
            data={data}
            projectId={projectId}
            canWrite={Boolean(startIn)}
            onChanged={onChanged}
            onWrite={() => setChanging({ section: null, words: data.ownForFile?.words })}
            onRead={(version) => setReading({ version })}
          />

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

          {data.statusLists.map((list) => (
            <PrdSuggestions
              key={`suggestions:${list.branch}:${list.set}`}
              list={list}
              projectId={projectId}
              slug={data.slug}
              onAccept={
                startIn
                  ? (s) =>
                      setChanging({
                        section: null,
                        words: acceptWords(s, PRD_WORDS_MAX),
                        suggestion: suggestionKey(s),
                      })
                  : null
              }
            />
          ))}

          <PrdVisuals data={data} items={items} onSelect={setOpenId} />

          <section className="ui-prd-card ui-prd-list" aria-label={PRD_COPY.checklist}>
            <div className="ui-prd-list-head">
              <h3 className="ui-prd-list-title">{PRD_COPY.checklist}</h3>
              <span className="ui-prd-list-count">{PRD_COPY.count.items(data.counts.total)}</span>
              {canEdit && data.phases.length > 0 && (
                <button
                  type="button"
                  className="ui-btn-ghost min-h-11"
                  onClick={() => setAdding(true)}
                >
                  {PRD_CHANGE_COPY.addButton}
                </button>
              )}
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
                {data.phases.length > 1 && (
                  <select
                    className="ui-prd-phase-pick"
                    aria-label={PRD_COPY.phasePick.label}
                    value={phaseKey}
                    onChange={(e) => setPhaseKey(e.target.value)}
                  >
                    <option value="all">{PRD_COPY.phasePick.all}</option>
                    {data.phases.map((phase) => (
                      <option key={phase.key} value={phase.key}>
                        {phase.label}
                      </option>
                    ))}
                  </select>
                )}
                {tools.length > 0 && (
                  <select
                    className="ui-prd-phase-pick"
                    aria-label={PRD_COPY.toolPick.label}
                    value={tool}
                    onChange={(e) => setTool(e.target.value)}
                  >
                    <option value="all">{PRD_COPY.toolPick.all}</option>
                    {tools.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            {data.phases.map((phase) => {
              if (phaseKey !== "all" && phase.key !== phaseKey) return null;
              const shown = phase.items.filter(
                (i) =>
                  matchesFilter(i.status, filter) && (tool === "all" || i.session?.aiTool === tool),
              );
              if (shown.length === 0) return null;
              return (
                <div key={phase.key}>
                  <div className="ui-prd-phase">
                    <span>{phase.label}</span>
                    <span className="ui-prd-phase-count">
                      {builtLine({
                        built: phase.items.filter((i) => isBuilt(i.status)).length,
                        verified: phase.verified,
                        total: phase.items.length,
                      })}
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

      {data.dropped && data.dropped.length > 0 && (
        <section className="ui-prd-card ui-prd-problems">
          <h3 className="ui-prd-kicker">{PRD_COPY.dropped(data.dropped.length)}</h3>
          <p>{PRD_COPY.droppedMeans}</p>
          <ul>
            {data.dropped.map((d) => (
              <li key={d.id}>
                <strong>{d.id}</strong> {d.title}.{" "}
                {d.when ? `${PRD_COPY.droppedSince(d.when)}: ` : ""}
                {d.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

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

      {adding && projectId && onChanged && (
        <AddItem
          projectId={projectId}
          slug={data.slug}
          phases={data.phases}
          {...(adding === true
            ? {}
            : {
                start: { title: adding.title, words: decisionWords(adding) },
                onAdded: () =>
                  answerDecision({ projectId, slug: data.slug }, adding.key, "accepted"),
              })}
          onClose={() => setAdding(null)}
          onChanged={onChanged}
        />
      )}

      {open && (
        <ItemSheet
          screenOf={projectId ? { projectId, slug: data.slug } : null}
          onChanged={onChanged}
          sections={data.sections}
          onRead={(section, part) => {
            setOpenId(null);
            setReading({ section, part });
          }}
          item={open}
          at={standsAt(data.phases, open.id)}
          queued={data.queue.find((q) => q.id === open.id) ?? null}
          onClose={() => setOpenId(null)}
          start={
            startIn
              ? {
                  projectName: startIn,
                  slug: data.slug,
                  version: data.version,
                  versionWhen: data.versionWhen,
                  walkSet: data.walkSet ?? data.statusLists[0]?.set ?? null,
                  keptPrivate: data.private,
                }
              : null
          }
        />
      )}
    </div>
  );
}
