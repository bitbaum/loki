"use client";

import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { usePoll } from "@/hooks/use-poll";
import type { LoadedInbox } from "@/lib/inbox/list-load";
import { INBOX_GROUPS, type InboxRow } from "@/lib/inbox/list";
import { cn } from "@/lib/utils";

const GROUP_LABEL = Object.fromEntries(INBOX_GROUPS.map((g) => [g.id, g.label]));

function Row({ row }: { row: InboxRow }) {
  return (
    <li>
      <Link
        href={row.href}
        className="ui-dlist-row"
        aria-label={`${row.who}: ${row.text} ${row.action}`}
      >
        <span
          className={cn(
            "ui-dot",
            row.group === "failed-runs" ? "ui-dot-negative" : "ui-dot-warning",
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
 * The Inbox's list (redesign PRD 6.3): every decision that waits for you,
 * one line each, in fixed groups; what is from the last two weeks first, and
 * older things apart, said to be old. A line opens the place where the
 * decision is made. Loading, nothing waiting and "could not be read" each say
 * what is true.
 */
export function InboxList() {
  const { data, loading, error, refetch } = usePoll<{ inbox: LoadedInbox }>(
    "/api/v1/inbox",
    30_000,
  );
  const inbox = data?.inbox;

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

  return (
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
                  <Row key={row.id} row={row} />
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
              <Row key={row.id} row={row} />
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
}
