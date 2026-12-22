"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { usePoll } from "@/hooks/use-poll";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ActionButtons } from "@/components/today/ActionButtons";
import type { LoadedInbox } from "@/lib/inbox/list-load";
import { INBOX_GROUPS, type InboxRow } from "@/lib/inbox/list";
import { cn } from "@/lib/utils";
import { ListDetail } from "@/components/ui/list-detail";

const GROUP_LABEL = Object.fromEntries(INBOX_GROUPS.map((g) => [g.id, g.label]));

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
        <span className="ui-dlist-action">{row.action}</span>
      </Link>
    </li>
  );
}

/**
 * The decision panel (redesign PRD 6.3, "Inbox list and decision panel"): the
 * whole of the selected line, why Loki asks, and the one thing to do. An
 * approval is answered right here; anything else opens where it is decided.
 */
function DecisionPanel({ row, onClose }: { row: InboxRow; onClose: () => void }) {
  return (
    <aside
      className="ui-dpanel"
      aria-label={`${row.who}: the decision`}
      data-testid="decision-panel"
    >
      <div className="ui-dpanel-head">
        <div>
          <p className="ui-dpanel-who">{row.who}</p>
          <p className="ui-dpanel-age">
            {GROUP_LABEL[row.group]} · {row.age === "now" ? "just now" : `${row.age} ago`}
            {row.old ? " · may already be fixed" : ""}
          </p>
        </div>
        <button
          type="button"
          className="ui-btn-secondary hidden min-h-11 md:inline-flex"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <p className="ui-dpanel-text">{row.detail ?? row.text}</p>
      {row.reason && (
        <p className="ui-dpanel-reason">
          <strong>Why Loki asks:</strong> {row.reason}
        </p>
      )}
      <div className="ui-dpanel-actions">
        {row.actionId && <ActionButtons key={row.actionId} actionId={row.actionId} compact />}
        <Link href={row.href} className="ui-btn-secondary min-h-11">
          {row.actionId ? "Open in Approvals" : row.action}
        </Link>
      </div>
    </aside>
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
  const { data, loading, error, refetch } = usePoll<{ inbox: LoadedInbox }>(
    "/api/v1/inbox",
    30_000,
  );
  const inbox = data?.inbox;
  // A line opens in the panel beside the list on a computer, and as a
  // full-screen detail with Back on a phone.
  // undefined: not chosen yet. null: closed. A computer opens the first line
  // until the person closes it; a phone starts on the list.
  const [pickedId, setPickedId] = useState<string | null | undefined>(undefined);
  const closePicked = useCallback(() => setPickedId(null), []);
  const wide = useMediaQuery("(min-width: 768px)");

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
        <span>
          The Inbox could not be read{error ? `: ${error}` : ""}. Nothing here says it is empty.
        </span>
        <button type="button" className="ui-btn-secondary min-h-11" onClick={refetch}>
          Try again
        </button>
      </div>
    );
  }

  const unread =
    inbox.unread.length > 0 ? (
      <p className="ui-dlist-note" role="status">
        Could not be read just now: {inbox.unread.map((g) => GROUP_LABEL[g]).join(", ")}. They are
        not counted above.
      </p>
    ) : null;

  if (inbox.total === 0) {
    return (
      <section className="ui-dlist" aria-label="What needs you">
        <p className="ui-dlist-clear">
          <Check className="h-5 w-5 text-status-positive" aria-hidden="true" />
          {inbox.unread.length > 0 ? "Nothing that could be read needs you." : "Nothing needs you."}
        </p>
        {unread}
      </section>
    );
  }

  // A line that was decided leaves the list, and the panel goes with it.
  const all = [...inbox.recent.flatMap((g) => g.rows), ...inbox.older];
  // On a computer the first line opens beside the list, so the pane is never
  // an empty "Pick a line". A phone still starts on the list.
  const picked =
    pickedId === undefined
      ? wide
        ? (all[0] ?? null)
        : null
      : (all.find((r) => r.id === pickedId) ?? null);
  const onSelect = (r: InboxRow) => setPickedId(r.id);

  const list = (
    <section className="ui-dlist" aria-label="What needs you">
      <p className="ui-dlist-headline">{inbox.headline}</p>
      {unread}
      {inbox.recent.length > 0 && (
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
      {inbox.older.length > 0 && (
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
      {/* What you reported yourself is not a decision that waits for you; it
            has its own list (redesign PRD section 4: "Sent by you"). */}
      <p className="ui-dlist-foot">
        <Link href="/my-feedback" className="ui-dlist-foot-link">
          Sent by you
        </Link>
      </p>
    </section>
  );

  return (
    <ListDetail
      detailOpen={Boolean(picked)}
      onBack={closePicked}
      backLabel="Inbox"
      emptyDetail={<p>Pick a line to see the decision.</p>}
      list={list}
      detail={picked ? <DecisionPanel row={picked} onClose={closePicked} /> : null}
    />
  );
}
