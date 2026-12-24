"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Loader2, MessagesSquare, X } from "lucide-react";
import { WIDE_QUERY } from "@/hooks/use-is-narrow";
import { useFetch } from "@/hooks/use-fetch";
import { postJson } from "@/lib/api/fetch";
import type { FeedbackRead } from "@/lib/feedback/read-report";
import { compactRelativeDate } from "@/lib/dates";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { FEEDBACK_WORK_PHASE, WAITING_ON } from "@/lib/feedback/work-phase";
import type { FeedbackLoopMetrics, UserFeedbackListItem } from "@/db/queries/site-feedback";
import type { FeedbackWorkView } from "@/lib/feedback/work-phase";
import { decisionFacts } from "@/lib/feedback/decision-facts";
import { reportTitle as titleFromText } from "@/lib/feedback/report-title";
import { rowStory } from "@/lib/feedback/row-story";
import { projectTitle } from "@/lib/project-display";
import { EmptyState } from "@/components/ui/empty-state";
import { PageLayout } from "@/components/ui/page-layout";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ListDetail } from "@/components/ui/list-detail";
import { Section } from "@/components/ui/section-heading";
import { List, ListRow } from "@/components/ui/list-row";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Modal } from "@/components/ui/modal";
import { FeedbackItemRow } from "@/components/feedback/FeedbackItemRow";
import { AGENT_MAX_OPEN_DEFAULT } from "@/lib/agent-session-limit";
import { NAV } from "@/config/navigation";
import {
  estimateNightCost,
  estimateText,
  NIGHT_NOT_APPROVED,
  type RunCostSample,
} from "@/config/autopilot-night";
import { DecisionCard } from "@/components/feedback/DecisionCard";
import { useFeedbackActions } from "@/components/feedback/use-feedback-actions";
import {
  RECOMMEND,
  doAllLabel,
  looksLine,
  recommendFor,
  summarizeDecisions,
  decisionKey,
  type Recommendation,
} from "@/lib/feedback/recommend";

type InboxItem = UserFeedbackListItem & {
  work: FeedbackWorkView;
  /** What a person calls the project (projectTitle), from the inbox route. */
  projectTitle?: string;
};

/**
 * /feedback — a queue of decisions Loki has already made, waiting for a yes.
 *
 * Rebuilt 2026-10-10 on the owner's rule: "if my involvement is needed, it
 * shouldn't take me more than 10 milliseconds … I should be able to tap
 * once and have some confidence that this tap leads to the correct
 * improvement, because all the evaluation was done before that one option
 * was given to me."
 *
 * Rebuilt again 2026-10-21 to the design reset (rows, not cards): the page's
 * one action is "Do all" (the round button in the top bar, confirmed in a
 * sheet that says what it spends). Each decision is ONE row — the report in
 * the reporter's words, the project and Loki's call in one grey line — with
 * the yes as the row's own small button, still one tap. Tapping the row opens
 * the whole decision (Loki's read, the facts, every other move) in a sheet.
 * Under way, Done and Filed away are rows too, their state in plain words;
 * they were cards of badges and collapsed boxes.
 */
export function reportsSubLine(m: {
  total: number;
  open: number;
  resolved: number;
  archived: number;
}): string {
  const parts = [
    m.open > 0 ? `${m.open} still open` : null,
    m.archived > 0 ? `${m.archived} archived` : null,
  ].filter((p): p is string => p !== null);
  return parts.length ? parts.join(" · ") : "all handled";
}

export function FeedbackInbox() {
  const {
    data,
    loading,
    error: loadError,
    refetch,
  } = useFetch<{
    feedback: InboxItem[];
    metrics: FeedbackLoopMetrics | null;
    night: { night: string; note: string } | null;
    runCosts?: RunCostSample[];
  }>("/api/feedback/inbox");
  const searchParams = useSearchParams();
  const requestedProject = searchParams.get("project");
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const { busyId, error, notice, dispatchFix, runInCloud, setStatus, feature } =
    useFeedbackActions(refetch);
  /**
   * Decisions taken on this screen, keyed by the decision itself (item + kind
   * + the run it was about), not the item alone. Keyed by item, a "Build it"
   * tap stayed "taken" after that run failed and the item came back as a new
   * "Try again" decision — the card then read "Done — try again" over a
   * failure (2026-10-21, Substrata). A new run or a new kind is a new decision.
   */
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const isTaken = (f: { id: string; dispatchedRunId?: string | null }, rec: Recommendation) =>
    taken.has(decisionKey(f, rec));
  /** The report opened in the sheet, and whether "Do all" is being confirmed. */
  // `?focus=<id>` opens that report's sheet: the Inbox's list and the waiting
  // reports link to one report this way. The parameter was written by those
  // links and read by nothing, so they opened the list and not the report.
  const [openId, setOpenId] = useState<string | null>(() => searchParams.get("focus"));
  const wide = useMediaQuery(WIDE_QUERY);
  const [confirmAll, setConfirmAll] = useState(false);
  /** Which takeable decisions "Do all" will take. Null until the sheet opens. */
  const [pickedAll, setPickedAll] = useState<Set<string> | null>(null);
  // Every project named the way a person names it, never its folder key:
  // the route's projectTitle, keyed by the name the filter uses.
  const titleByName = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of data?.feedback ?? []) if (f.projectTitle) m.set(f.projectName, f.projectTitle);
    return m;
  }, [data]);
  const titleOf = (name: string) => titleByName.get(name) ?? projectTitle({ name });
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);
  // Loki's read of each new report (lib/feedback/read-report), asked for one
  // at a time as the queue is open: the owner should never tap "Build" on a
  // report they have not had explained. Bounded per page load.
  const [reads, setReads] = useState<Record<string, FeedbackRead | null>>({});
  const [readingId, setReadingId] = useState<string | null>(null);

  const all = useMemo(() => data?.feedback ?? [], [data]);
  const metrics = data?.metrics ?? null;
  const night = data?.night ?? null;

  useEffect(() => {
    if (!requestedProject || all.length === 0) return;
    const match = all.find(
      (f) => f.projectName === requestedProject || f.projectId === requestedProject,
    );
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resolving a URL param against fetched data
    setProjectFilter(match ? match.projectName : null);
  }, [requestedProject, all]);

  // While any fix is in flight, keep the phases fresh.
  useEffect(() => {
    const live = all.some(
      (f) => f.status !== FEEDBACK_STATUS.RESOLVED && f.work.waitingOn === WAITING_ON.MACHINE,
    );
    if (!live) return;
    const t = window.setInterval(() => refetch(), 8_000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll while any row is live
  }, [all.map((f) => `${f.work.phase}:${f.work.waitingOn}`).join("|")]);

  const projects = useMemo(() => {
    const byName = new Map<string, { name: string; id: string; open: number }>();
    for (const f of all) {
      if (f.status === FEEDBACK_STATUS.ARCHIVED) continue;
      const entry = byName.get(f.projectName) ?? { name: f.projectName, id: f.projectId, open: 0 };
      if (f.status === FEEDBACK_STATUS.NEW || f.status === FEEDBACK_STATUS.DISPATCHED)
        entry.open += 1;
      byName.set(f.projectName, entry);
    }
    return [...byName.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  }, [all]);

  const filtered = projectFilter ? all.filter((f) => f.projectName === projectFilter) : all;

  // The clock the recommendations are judged against: taken once per load
  // of the list (a render must not read the clock, and a decision does not
  // change by the second).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-stamp when the list reloads
    setNow(Date.now());
  }, [data]);
  // Loki's decision per row, surest and cheapest first.
  const decisions = useMemo(() => {
    return filtered
      .map((f) => ({
        f,
        rec: recommendFor(
          {
            status: f.status,
            work: f.work,
            source: f.source ?? null,
            createdAt: f.createdAt,
            duplicateCount: f.duplicateCount,
            runnable: f.runnable !== false,
            page: f.page ?? null,
            reporterName: f.reporterName ?? null,
            reporterIsOwner: f.reporterUserId ? f.reporterUserId === f.userId : undefined,
          },
          now,
        ),
      }))
      .filter((d): d is { f: InboxItem; rec: Recommendation } => d.rec !== null)
      .sort((a, b) => b.rec.priority - a.rec.priority);
  }, [filtered, now]);
  const decided = new Set(decisions.map((d) => d.f.id));
  const underWay = filtered.filter(
    (f) =>
      f.status !== FEEDBACK_STATUS.RESOLVED &&
      f.status !== FEEDBACK_STATUS.ARCHIVED &&
      !decided.has(f.id),
  );
  const done = filtered.filter((f) => f.status === FEEDBACK_STATUS.RESOLVED);
  const archived = filtered.filter((f) => f.status === FEEDBACK_STATUS.ARCHIVED);
  const summary = summarizeDecisions(
    decisions.filter((d) => !isTaken(d.f, d.rec)).map((d) => d.rec),
  );

  /** Take one decision — the same routes the full row uses. */
  const inFlight = useRef<string | null>(null);
  // Opening the list never marks a report read (R134 item 6). Loki reads a
  // report only after the person opens it.
  useEffect(() => {
    if (!openId || inFlight.current) return;
    const row = all.find((f) => f.id === openId);
    if (!row || row.read || openId in reads) return;
    const id = openId;
    inFlight.current = id;
    Promise.resolve()
      .then(() => setReadingId(id))
      .then(() => postJson(`/api/feedback/${id}/read`, {}))
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { read?: FeedbackRead | null };
        setReads((r) => ({ ...r, [id]: body.read ?? null }));
      })
      .catch(() => setReads((r) => ({ ...r, [id]: null })))
      .finally(() => {
        inFlight.current = null;
        setReadingId(null);
      });
  }, [openId, all, reads]);

  const take = async (f: InboxItem, rec: Recommendation, ask?: string) => {
    switch (rec.kind) {
      case RECOMMEND.CONFIRM:
        await setStatus(f.id, FEEDBACK_STATUS.RESOLVED);
        break;
      case RECOMMEND.BUILD:
      case RECOMMEND.RETRY:
        await dispatchFix(f.id, ask ? { ask } : {});
        break;
      case RECOMMEND.CLOUD:
        if (f.work.commandId) await runInCloud(f.id, f.work.commandId);
        else await dispatchFix(f.id, {});
        break;
      case RECOMMEND.FILE:
        await setStatus(f.id, FEEDBACK_STATUS.ARCHIVED, rec.archiveReason);
        break;
      case RECOMMEND.CONNECT:
      case RECOMMEND.LOOK:
        return;
    }
    setTaken((s) => new Set(s).add(decisionKey(f, rec)));
  };

  const takeable = decisions.filter(
    (d) =>
      d.rec.kind !== RECOMMEND.CONNECT && d.rec.kind !== RECOMMEND.LOOK && !isTaken(d.f, d.rec),
  );
  const pickedSummary = summarizeDecisions(
    takeable.filter((d) => pickedAll?.has(d.f.id)).map((d) => d.rec),
  );
  const takeAll = async () => {
    const chosen = pickedAll;
    const todo = takeable.filter((d) => !chosen || chosen.has(d.f.id));
    setBatch({ done: 0, total: todo.length });
    for (const [i, d] of todo.entries()) {
      await take(d.f, d.rec);
      setBatch({ done: i + 1, total: todo.length });
    }
    setBatch(null);
  };

  const rowFor = (f: InboxItem) => ({
    onDispatch: (opts?: { note?: string; agent?: string }) => dispatchFix(f.id, opts ?? {}),
    onRunInCloud: f.work.commandId ? () => runInCloud(f.id, f.work.commandId!) : undefined,
    onResolve: () => setStatus(f.id, FEEDBACK_STATUS.RESOLVED),
    onArchive: () => setStatus(f.id, FEEDBACK_STATUS.ARCHIVED),
    onReopen: () => setStatus(f.id, FEEDBACK_STATUS.NEW),
    onFeature: () => feature(f.id, !f.featuredAt),
  });
  const projectOf = (f: InboxItem) =>
    projectFilter || projects.length <= 1 ? null : { id: f.projectId, name: f.projectName };
  const open = summary.total;
  // On a computer the first decision stands open beside the list. That is only
  // shown, never marked: Loki reads a report once a person opens it.
  const shownId = openId ?? (wide ? (decisions[0]?.f.id ?? null) : null);
  const opened = shownId ? all.find((f) => f.id === shownId) : null;
  const openedDecision = opened ? decisions.find((d) => d.f.id === opened.id) : null;

  // The most consequential tap on the page — 106 agent runs on 2026-11-12 —
  // was an unlabelled round icon in the top bar. It is a labelled button
  // under the sentence now; the top bar keeps icon-only actions for things
  // that change nothing.
  const doAll =
    open > 0 && summary.takeable > 0 ? (
      <button
        type="button"
        onClick={() => {
          setPickedAll(new Set(takeable.map((d) => d.f.id)));
          setConfirmAll(true);
        }}
        disabled={batch !== null || busyId !== null}
        className="ui-btn-secondary min-h-11 w-full"
      >
        {batch && <Loader2 className="ui-spinner-xs" />}
        {batch ? `${batch.done} of ${batch.total} done` : doAllLabel(summary)}
      </button>
    ) : null;
  const [allDecisions, setAllDecisions] = useState(false);
  const shownDecisions = allDecisions ? decisions : decisions.slice(0, DECISIONS_SHOWN);

  const body = (() => {
    if (loading && all.length === 0) {
      return (
        <p className="flex items-center gap-2 text-sm text-text-tertiary">
          <Loader2 className="ui-spinner-xs" /> Loading…
        </p>
      );
    }
    if (all.length === 0 && loadError) {
      return (
        <EmptyState
          icon={AlertTriangle}
          title="Could not load your feedback"
          action={
            <button type="button" onClick={refetch} className="ui-btn-secondary">
              Try again
            </button>
          }
        />
      );
    }
    if (all.length === 0) {
      return (
        <EmptyState
          icon={MessagesSquare}
          title="Reports from your sites land here"
          action={
            <Link href="/docs/feedback-widget" className="ui-btn-secondary">
              Add the feedback button to a site
            </Link>
          }
        />
      );
    }
    return (
      <>
        <div className="mb-4 flex flex-col gap-2">
          {projects.length > 1 && (
            <ChoiceMenu
              label="Project"
              value={projectFilter ?? ALL_PROJECTS}
              align="start"
              options={[
                { value: ALL_PROJECTS, label: "All projects" },
                ...projects.map((p) => ({ value: p.name, label: titleOf(p.name) })),
              ]}
              onChange={(v) => setProjectFilter(v === ALL_PROJECTS ? null : v)}
            />
          )}
          <div>
            <p className="ui-activity-lede">
              {open === 0
                ? underWay.length
                  ? `Nothing waits on you. ${underWay.length} ${underWay.length === 1 ? "is" : "are"} under way.`
                  : "Nothing waits on you."
                : `${open} ${open === 1 ? "report needs" : "reports need"} a yes.`}
            </p>
            {(night || (open > 0 && looksLine(summary))) && (
              <p className="ui-activity-lede-sub">
                {[open > 0 ? looksLine(summary) : null, night?.note].filter(Boolean).join(" ")}
                {/* A plan nobody approved is a problem with a way forward:
                    say where, on the same line (2026-11-12). */}
                {night?.note.includes(NIGHT_NOT_APPROVED) && (
                  <>
                    {" "}
                    <Link
                      href={`${NAV.settings.href}#autopilot`}
                      className="font-medium text-text-primary underline underline-offset-2"
                    >
                      Autopilot settings
                    </Link>
                  </>
                )}
              </p>
            )}
          </div>
          {doAll}
        </div>

        {error && <p className="ui-prompt-sheet-error">{error}</p>}
        {notice && <p className="text-sm text-text-secondary">{notice}</p>}

        {open > 0 && (
          <Section
            title="Needs a yes"
            right={
              decisions.length > DECISIONS_SHOWN ? (
                <button
                  type="button"
                  onClick={() => setAllDecisions((v) => !v)}
                  className="ui-section-link"
                >
                  {allDecisions ? "Show fewer" : `See all ${decisions.length}`}
                </button>
              ) : undefined
            }
          >
            <List aria-label="Needs a yes">
              {shownDecisions.map(({ f, rec }) => (
                <ListRow
                  key={f.id}
                  onClick={() => setOpenId(f.id)}
                  current={wide && shownId === f.id}
                  title={reportTitle(f)}
                  // Which project, then how old — the age last. Loki's call is
                  // the button at the end, and is named here only when it is
                  // not the button's own word. The age stays IN this line, not
                  // in the trailing slot: beside "Build it" a trailing age
                  // left the report's own words a 20-character ellipsis.
                  secondary={
                    isTaken(f, rec)
                      ? `Done: ${rec.label.toLowerCase()}`
                      : [
                          projectOf(f)
                            ? titleOf(f.projectName)
                            : f.page && f.page !== "/"
                              ? f.page
                              : "Home page",
                          rec.kind === RECOMMEND.BUILD ? null : kindWord(rec),
                          compactRelativeDate(f.createdAt),
                        ]
                          .filter(Boolean)
                          .join(" · ")
                  }
                  menu={
                    isTaken(f, rec) || !oneTap(rec) ? undefined : (
                      <button
                        type="button"
                        onClick={() => void take(f, rec, f.read?.ask ?? undefined)}
                        disabled={busyId !== null}
                        className="ui-row-verb"
                        aria-label={`${rec.label}: ${reportTitle(f)}`}
                      >
                        {busyId === f.id && <Loader2 className="ui-spinner-xs" />}
                        {rec.label}
                      </button>
                    )
                  }
                />
              ))}
            </List>
          </Section>
        )}

        <ItemSection
          title="Under way"
          items={underWay}
          limit={10}
          onOpen={setOpenId}
          titleOf={titleOf}
          showProject={!projectFilter && projects.length > 1}
        />
        <ItemSection
          title="Done"
          items={done}
          limit={5}
          onOpen={setOpenId}
          titleOf={titleOf}
          showProject={!projectFilter && projects.length > 1}
        />
        <ItemSection
          title="Filed away"
          items={archived}
          limit={5}
          onOpen={setOpenId}
          titleOf={titleOf}
          showProject={!projectFilter && projects.length > 1}
        />

        <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-text-tertiary">
          <span className="min-w-0">
            {metrics && metrics.total > 0 ? metricsLine(metrics) : null}
          </span>
          <span className="flex items-center gap-4">
            <Link href="/inbox/studio" className="ui-link-muted min-h-11 whitespace-nowrap">
              Studio requests
            </Link>
          </span>
        </p>
      </>
    );
  })();

  return (
    <PageLayout title="Inbox" kind="split">
      <ListDetail
        detailOpen={Boolean(opened)}
        onBack={() => setOpenId(null)}
        backLabel="Reports"
        list={body}
        detail={
          opened ? (
            <div className="ui-prompt-sheet-body">
              <h2 className="ui-prompt-sheet-title">{titleOf(opened.projectName)}</h2>
              {openedDecision ? (
                <DecisionCard
                  item={opened}
                  rec={openedDecision.rec}
                  busy={busyId === opened.id}
                  taken={isTaken(opened, openedDecision.rec)}
                  project={projectOf(opened)}
                  onTake={(ask) => void take(opened, openedDecision.rec, ask)}
                  read={reads[opened.id] ?? opened.read ?? null}
                  reading={readingId === opened.id}
                  rowProps={rowFor(opened)}
                />
              ) : (
                <FeedbackItemRow
                  feedback={opened}
                  projectName={opened.projectName}
                  project={projectOf(opened)}
                  busy={busyId === opened.id}
                  {...rowFor(opened)}
                />
              )}
            </div>
          ) : null
        }
      />

      {confirmAll &&
        createPortal(
          <Modal
            onClose={() => setConfirmAll(false)}
            size="sm"
            position="bottom-mobile"
            padded={false}
            className="flex flex-col"
          >
            <div className="ui-prompt-sheet-head">
              <h2 className="ui-prompt-sheet-title">{doAllLabel(summary)}</h2>
              <button
                type="button"
                onClick={() => setConfirmAll(false)}
                className="ui-topbar-btn shrink-0"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="ui-prompt-sheet-body">
              <p className="text-sm text-text-secondary">
                Loki takes its own advice on the reports you leave ticked. Untick any you want to
                decide yourself. Anything filed away comes back with one tap.
              </p>
              <ul className="mt-3 flex flex-col gap-2">
                {takeable.map((d) => {
                  const id = d.f.id;
                  const on = pickedAll?.has(id) ?? false;
                  return (
                    <li key={id}>
                      <label className="flex min-h-11 items-start gap-3 text-sm text-text-primary">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={on}
                          onChange={() => {
                            setPickedAll((prev) => {
                              const next = new Set(prev ?? []);
                              if (next.has(id)) next.delete(id);
                              else next.add(id);
                              return next;
                            });
                          }}
                        />
                        <span>
                          {reportTitle(d.f)}
                          <span className="block text-text-secondary">{kindWord(d.rec)}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {pickedSummary.runs > 0 && (
                <p className="mt-2 text-sm text-text-primary" data-testid="do-all-cost">
                  Expected cost of {pickedSummary.runs} {pickedSummary.runs === 1 ? "run" : "runs"}:{" "}
                  {estimateText(estimateNightCost(data?.runCosts ?? [], pickedSummary.runs))}.
                </p>
              )}
              {pickedSummary.runs > AGENT_MAX_OPEN_DEFAULT && (
                <p className="mt-2 text-sm text-text-secondary">
                  The cloud builder runs {AGENT_MAX_OPEN_DEFAULT} at a time. Runs past that are
                  turned away and show on Activity, to send again later.
                </p>
              )}
            </div>
            <div className="ui-sheet-foot">
              <button
                type="button"
                onClick={() => {
                  setConfirmAll(false);
                  void takeAll();
                }}
                className="ui-btn-primary min-h-12 w-full"
                disabled={!pickedAll || pickedAll.size === 0}
              >
                {doAllConfirmWord(
                  summarizeDecisions(
                    takeable.filter((d) => pickedAll?.has(d.f.id)).map((d) => d.rec),
                  ),
                )}
              </button>
            </div>
          </Modal>,
          document.body,
        )}
    </PageLayout>
  );
}

const ALL_PROJECTS = "__all__";

/** Past this, "Needs a yes" stops being a list to decide and becomes a wall:
 *  112 rows, about 9000px on a phone (2026-11-12). */
const DECISIONS_SHOWN = 10;

/** The confirm button says what happens: "Start 106 runs", not "Do it". */
export function doAllConfirmWord(s: { runs: number; takeable: number }): string {
  if (s.runs > 0) return `Start ${s.runs} ${s.runs === 1 ? "run" : "runs"}`;
  return `Do all ${s.takeable}`;
}

/** What was reported, in the reporter's words — the row's title. */
function reportTitle(f: InboxItem): string {
  return titleFromText(decisionFacts(f).asked ?? "") || "A report with no words";
}

/** The kinds a row's own button can take in one tap; the rest open the sheet. */
function oneTap(rec: Recommendation): boolean {
  return rec.kind !== RECOMMEND.CONNECT && rec.kind !== RECOMMEND.LOOK;
}

/** Loki's recommendation, as the row says it. */
function kindWord(rec: Recommendation): string {
  switch (rec.kind) {
    case RECOMMEND.CONFIRM:
      return "Live, close it";
    case RECOMMEND.BUILD:
      return rec.runs ? "Build it, one agent run" : "Build it";
    case RECOMMEND.RETRY: {
      // Why the last try failed, not just that it did: 60 rows read "Last try
      // failed · Try again" with the reason only inside the sheet.
      const first = rec.why.split(/(?<=[.!?])\s/)[0]?.replace(/\.$/, "");
      return first || "Last try failed";
    }
    case RECOMMEND.CLOUD:
      return "Waiting for this computer";
    case RECOMMEND.FILE:
      return "Old, file it away";
    case RECOMMEND.CONNECT:
      return "Needs a repository";
    case RECOMMEND.LOOK:
      return "Live, needs your eyes";
  }
}

/** Under way / Done / Filed away: rows with the state in words, opened on tap. */
function ItemSection({
  title,
  items,
  limit,
  onOpen,
  titleOf,
  showProject,
}: {
  title: string;
  items: InboxItem[];
  limit: number;
  onOpen: (id: string) => void;
  titleOf: (name: string) => string;
  showProject: boolean;
}) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, limit);
  return (
    <Section
      title={`${title} · ${items.length}`}
      right={
        items.length > limit ? (
          <button type="button" onClick={() => setAll((v) => !v)} className="ui-section-link">
            {all ? "Show fewer" : "See all"}
          </button>
        ) : undefined
      }
    >
      <List aria-label={title}>
        {shown.map((f) => {
          const story = rowStory({
            work: f.work,
            page: f.page ?? null,
            runnable: f.runnable !== false,
            hadRun: !!f.dispatchedRunId,
            resolvedAt: f.resolvedAt ?? null,
            archiveReason: f.archiveReason ?? null,
          });
          return (
            <ListRow
              key={f.id}
              onClick={() => onOpen(f.id)}
              title={reportTitle(f)}
              status={
                f.work.phase === FEEDBACK_WORK_PHASE.FAILED ||
                f.work.phase === FEEDBACK_WORK_PHASE.STUCK
                  ? "negative"
                  : undefined
              }
              secondary={[
                showProject ? titleOf(f.projectName) : null,
                story.headline.replace(/\.$/, ""),
              ]
                .filter(Boolean)
                .join(" · ")}
              // The line already carries a time ("you confirmed it 30d ago"):
              // a second, unlabelled one beside it was the report's own age.
              trailing={
                /\bago\b|\bjust now\b/.test(story.headline)
                  ? undefined
                  : compactRelativeDate(f.createdAt)
              }
            />
          );
        })}
      </List>
    </Section>
  );
}

/** "6 days" / "9 hours": a footer a person reads, not "6d median". */
function fixedInWords(hours: number): string {
  if (hours < 1) return "an hour";
  if (hours < 48) {
    const h = Math.round(hours);
    return `${h} ${h === 1 ? "hour" : "hours"}`;
  }
  return `${Math.round(hours / 24)} days`;
}

/** The fleet-wide loop as one sentence. Pure; pinned by feedback-numbers-add-up. */
export function metricsLine(m: FeedbackLoopMetrics): string {
  const parts = [
    `${m.total} reports`,
    m.open > 0 ? `${m.open} open` : null,
    `${m.resolved} done${m.resolved30d > 0 ? ` (${m.resolved30d} in the last 30 days)` : ""}`,
    m.archived > 0 ? `${m.archived} filed away` : null,
    m.medianResolutionHours != null
      ? `usually fixed in about ${fixedInWords(m.medianResolutionHours)}`
      : null,
  ].filter((p): p is string => p !== null);
  return parts.join(" · ");
}
