"use client";

import Link from "next/link";
import { WIDE_QUERY } from "@/hooks/use-is-narrow";
import { useInbox } from "@/hooks/use-inbox-count";
import { useCallback, useState } from "react";
import { Check, ChevronRight, Loader2, X } from "lucide-react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { SessionAnswer } from "./SessionAnswer";
import { StallAnswer } from "./StallAnswer";
import { WhatHappened } from "./WhatHappened";
import {
  DismissDecision,
  FailedRunsDecision,
  ReportDecision,
  RequestDecision,
  WasteDecision,
} from "./decisions";
import { CleanupPanel } from "@/components/machines/CleanupPanel";
import { ActionButtons } from "@/components/today/ActionButtons";
import { INBOX_GROUPS, type InboxRow } from "@/lib/inbox/list";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { WhereFrom } from "@/components/ui/where-from";
import { ListDetail } from "@/components/ui/list-detail";

const GROUP_LABEL: Record<string, string | undefined> = Object.fromEntries(
  INBOX_GROUPS.map((g) => [g.id, g.label]),
);

function Row({
  row,
  selected,
  onSelect,
}: {
  row: InboxRow;
  /** True for the line open in the panel (a wide screen only). */
  selected: boolean;
  /** Set on a wide screen, where a line opens in the panel beside the list. */
  onSelect: ((row: InboxRow) => void) | null;
}) {
  return (
    <li>
      <Link
        href={row.href}
        className="ui-dlist-row"
        data-selected={selected || undefined}
        aria-current={selected ? "true" : undefined}
        aria-label={`${row.who}: ${row.text} ${row.action}`}
        onClick={(event) => {
          if (!onSelect || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
            return;
          }
          event.preventDefault();
          onSelect(row);
        }}
      >
        <span
          className={cn(
            "ui-dot",
            row.group === "failed-runs" || row.urgent ? "ui-dot-negative" : "ui-dot-warning",
          )}
          aria-hidden="true"
        />
        <span className="ui-dlist-who">{row.who}</span>
        <span className="ui-dlist-text">{row.text}</span>
        <span className={cn("ui-dlist-age", row.old && "ui-dlist-age-old")}>{row.age}</span>
        <span className="ui-dlist-action">
          {row.action}
          <ChevronRight className="h-4 w-4 md:hidden" aria-hidden="true" />
        </span>
      </Link>
    </li>
  );
}

/**
 * The decision panel (redesign PRD 6.3, "Inbox list and decision panel"): what
 * kind of decision it is, the whole of the selected line, why Loki asks, and
 * the decision at the foot. Every kind that can be decided here is; a project
 * or a machine that needs you opens where it is put right.
 */
function DecisionPanel({
  row,
  position,
  onClose,
  onDone,
}: {
  row: InboxRow;
  /** "3 of 12": where this line sits in the list. */
  position: string;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <aside
      className="ui-dpanel"
      aria-label={`${row.who}: the decision`}
      data-testid="decision-panel"
    >
      <div className="ui-dpanel-head">
        <div className="min-w-0">
          <p className="ui-dpanel-kind">
            {GROUP_LABEL[row.group]} · {position}
          </p>
          <h2 className="ui-dpanel-title">{row.text}</h2>
          <p className="ui-dpanel-age">
            {row.who} · {row.age}
            {row.old ? " · may already be fixed" : ""}
          </p>
        </div>
        <button
          type="button"
          className="ui-icon-btn hidden min-h-11 min-w-11 md:inline-flex"
          aria-label="Close"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {row.detail && row.detail !== row.text && (
        <div className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">{row.actionId ? "What Loki would do" : "In full"}</h3>
          <p className="ui-dpanel-text">{row.detail}</p>
        </div>
      )}
      {row.reason && (
        <div className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">Why Loki asks</h3>
          <p className="ui-dpanel-text">{row.reason}</p>
        </div>
      )}
      {row.stall && <StallAnswer key={row.id} session={row.stall} onDone={onDone} />}
      {row.session && <SessionAnswer key={row.id} session={row.session} onDone={onDone} />}
      <Decide key={`decide:${row.id}`} row={row} onDone={onDone} />
    </aside>
  );
}

/** The foot of the panel: the yes and the no of this kind of line. */
function Decide({ row, onDone }: { row: InboxRow; onDone: () => void }) {
  if (row.actionId) {
    return (
      <div className="ui-dpanel-actions">
        <ActionButtons actionId={row.actionId} panel onDone={onDone} />
        <Link href={row.href} className="ui-dpanel-more">
          Open in Approvals
        </Link>
        <p className="ui-dpanel-promise">Nothing is done until you approve.</p>
      </div>
    );
  }
  if (row.feedback) {
    return (
      <ReportDecision
        feedback={row.feedback}
        words={row.detail ?? row.text}
        href={row.href}
        onDone={onDone}
      />
    );
  }
  if (row.failed) {
    return <FailedRunsDecision failed={row.failed} href={row.href} onDone={onDone} />;
  }
  if (row.requestId) {
    return <RequestDecision requestId={row.requestId} href={row.href} onDone={onDone} />;
  }
  if (row.cleanup) {
    return (
      <div className="ui-dpanel-part">
        <CleanupPanel
          machineId={row.cleanup.machine}
          computer={row.cleanup.computer}
          only={row.cleanup.only}
          last={null}
          onDone={onDone}
        />
        <Link href={row.href} className="ui-dpanel-more self-start">
          Open Compute
        </Link>
      </div>
    );
  }
  if (row.waste) return <WasteDecision waste={row.waste} onDone={onDone} />;
  if (row.dismiss) {
    return (
      <DismissDecision dismiss={row.dismiss} href={row.href} action={row.action} onDone={onDone} />
    );
  }
  return (
    <div className="ui-dpanel-actions">
      <Link href={row.href} className={row.session ? "ui-dpanel-more" : "ui-dpanel-yes"}>
        {row.session ? "Open the terminal" : row.action}
      </Link>
    </div>
  );
}

type Span = "all" | "recent" | "older";

/** What you reported yourself is not a decision that waits for you; it has its
 *  own list (redesign PRD section 4: "Sent by you"). */
function SentByYou() {
  return (
    <p className="ui-dlist-foot">
      <Link href="/inbox/sent" className="ui-dlist-foot-link">
        Sent by you
      </Link>
    </p>
  );
}

/**
 * The Inbox's list (redesign PRD 6.3): every decision that waits for you,
 * one line each, in fixed groups; what is from the last two weeks first, and
 * older things apart, said to be old. A line opens the place where the
 * decision is made; on a wide screen it opens in a panel beside the list
 * first. Loading, nothing waiting and "could not be read" each say what is
 * true.
 */
export function InboxList() {
  const { inbox, loading, failed, refetch, readAt } = useInbox();
  // A line opens in the panel beside the list on a computer, and as a
  // full-screen detail with Back on a phone.
  // undefined: not chosen yet. null: closed. A computer opens the first line
  // until the person closes it; a phone starts on the list.
  const [pickedId, setPickedId] = useState<string | null | undefined>(undefined);
  const closePicked = useCallback(() => setPickedId(null), []);
  const wide = useMediaQuery(WIDE_QUERY);
  const [span, setSpan] = useState<Span>("all");
  const [testsShown, setTestsShown] = useState(false);

  if (loading && !inbox) {
    return (
      <p className="ui-dlist-note" role="status">
        <Loader2 className="ui-spinner" aria-hidden="true" /> Looking at what needs you…
      </p>
    );
  }
  if (!inbox) {
    return (
      <div className="ui-dlist-note" role="alert">
        <span>The Inbox could not be read just now. That does not mean it is empty.</span>
        <button type="button" className="ui-btn-secondary min-h-11" onClick={refetch}>
          Try again
        </button>
      </div>
    );
  }

  const unread = failed ? (
    <p className="ui-dlist-note" role="status">
      This could not be read again just now. It shows what was read before.
    </p>
  ) : inbox.unread.length > 0 ? (
    <p className="ui-dlist-note" role="status">
      Could not be read just now:{" "}
      {inbox.unread.map((g) => GROUP_LABEL[g] ?? "Open sessions").join(", ")}. They are not counted
      above.
    </p>
  ) : null;

  const tests = inbox.tests ?? [];
  if (inbox.total === 0 && tests.length === 0) {
    return (
      <section className="ui-dlist" aria-label="What needs you">
        <EmptyState
          icon={Check}
          size="lg"
          title={
            inbox.unread.length > 0 ? "Nothing that could be read needs you." : "Nothing needs you."
          }
          action={
            <Link href="/loki" className="ui-btn-primary min-h-11">
              Ask Loki what to do next
            </Link>
          }
        />
        {unread}
        <SentByYou />
        <WhatHappened />
      </section>
    );
  }

  // The choice of a stretch of time is offered only while both have lines.
  const both = inbox.recent.length > 0 && inbox.older.length > 0;
  const showRecent = !both || span !== "older";
  const showOlder = !both || span !== "recent";

  // A line that was decided leaves the list, and the panel goes with it.
  const all = [
    ...(showRecent ? inbox.recent.flatMap((g) => g.rows) : []),
    ...(showOlder ? inbox.older : []),
    ...(testsShown ? tests : []),
  ];
  // On a computer the first line opens beside the list, so the pane is never
  // an empty "Pick a line". A phone still starts on the list.
  const picked =
    pickedId === undefined
      ? wide
        ? (all[0] ?? null)
        : null
      : // Decided, so gone from the list: a computer goes on to the next line.
        (all.find((r) => r.id === pickedId) ?? (wide && pickedId ? (all[0] ?? null) : null));
  const onSelect = (r: InboxRow) => setPickedId(r.id);

  const list = (
    <section className="ui-dlist" aria-label="What needs you">
      <div className="ui-dlist-top">
        <p className="ui-dlist-headline">
          {inbox.headline} <WhereFrom of="needs-you" readAt={readAt} />
        </p>
        {(both || tests.length > 0) && (
          <div className="ui-dlist-filters" role="group" aria-label="Which lines to show">
            {both &&
              (
                [
                  ["all", `All ${inbox.total}`],
                  ["recent", `Last 2 weeks ${inbox.recentCount}`],
                  ["older", `Older ${inbox.older.length}`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={span === id}
                  className="ui-dlist-filter"
                  onClick={() => setSpan(id)}
                >
                  {label}
                </button>
              ))}
            {tests.length > 0 && (
              <button
                type="button"
                aria-pressed={testsShown}
                className="ui-dlist-filter"
                onClick={() => setTestsShown(!testsShown)}
              >
                {testsShown ? "Hide" : "Show"} test items · {tests.length}
              </button>
            )}
          </div>
        )}
      </div>
      {unread}
      {showRecent && inbox.recent.length > 0 && (
        <div className="ui-dlist-span">
          <h2 className="ui-dlist-span-title">
            Last 2 weeks <span>{inbox.recentCount}</span>
          </h2>
          {inbox.recent.map((group) => (
            <div key={group.id} id={group.id}>
              <h3 className="ui-dlist-group-title">
                {group.label} <span>{group.rows.length}</span>
              </h3>
              <ul className="ui-dlist-rows">
                {group.rows.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    selected={row.id === picked?.id}
                    onSelect={onSelect}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {showOlder && inbox.older.length > 0 && (
        <div className="ui-dlist-span">
          <p className="ui-dlist-older">
            <strong>Older than 2 weeks · {inbox.older.length}</strong> These may already be fixed.
            Check them or close them.
          </p>
          <ul className="ui-dlist-rows">
            {inbox.older.map((row) => (
              <Row key={row.id} row={row} selected={row.id === picked?.id} onSelect={onSelect} />
            ))}
          </ul>
        </div>
      )}
      {testsShown && tests.length > 0 && (
        <div className="ui-dlist-span">
          <h2 className="ui-dlist-span-title">
            Test items <span>{tests.length}</span>
          </h2>
          <ul className="ui-dlist-rows">
            {tests.map((row) => (
              <Row key={row.id} row={row} selected={row.id === picked?.id} onSelect={onSelect} />
            ))}
          </ul>
        </div>
      )}
      <SentByYou />
      <WhatHappened />
    </section>
  );

  return (
    <ListDetail
      className="ui-inbox-split"
      detailOpen={Boolean(picked)}
      onBack={closePicked}
      backLabel="Inbox"
      emptyDetail={<p>Pick a line to see the decision.</p>}
      list={list}
      detail={
        picked ? (
          <DecisionPanel
            row={picked}
            position={`${all.indexOf(picked) + 1} of ${all.length}`}
            onClose={closePicked}
            onDone={refetch}
          />
        ) : null
      }
    />
  );
}
