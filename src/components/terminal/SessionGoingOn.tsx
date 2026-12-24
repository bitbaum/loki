"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useFetch } from "@/hooks/use-fetch";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { formatViewerDateTime } from "@/lib/dates";
import type { GoingOn, GoingOnLine } from "@/lib/session-going-on";
import { lastVisitEnd, markSessionSeen } from "@/lib/session-visit";

const visitKey = (machine: string, tab: string) => `${machine}:${tab.toLowerCase()}`;

/** Remembers that this session is being looked at, for "while you were away". */
export function useSessionSeen(machine: string, tab: string | null): void {
  useEffect(() => {
    if (!tab) return;
    const mark = () => {
      if (!document.hidden) markSessionSeen(localStorage, visitKey(machine, tab), Date.now());
    };
    mark();
    const timer = window.setInterval(mark, 60_000);
    document.addEventListener("visibilitychange", mark);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [machine, tab]);
}

function Lines({ lines, when }: { lines: GoingOnLine[]; when: (iso: string) => string }) {
  return (
    <ul className="flex flex-col">
      {lines.map((line) => {
        const body = (
          <>
            <span className="min-w-0 flex-1 break-words">{line.text}</span>
            {line.at && (
              <span className="shrink-0 text-xs text-text-tertiary">{when(line.at)}</span>
            )}
          </>
        );
        const row = "flex min-h-11 items-center gap-3 py-1.5 text-sm text-text-primary";
        return (
          <li key={`${line.text}:${line.at ?? ""}`}>
            {!line.href ? (
              <p className={row}>{body}</p>
            ) : line.href.startsWith("/") ? (
              <Link href={line.href} className={`${row} hover:underline`}>
                {body}
              </Link>
            ) : (
              <a
                href={line.href}
                target="_blank"
                rel="noreferrer"
                className={`${row} hover:underline`}
              >
                {body}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="ui-dpanel-label">{title}</h3>
      {children}
    </section>
  );
}

const quiet = "py-1.5 text-sm text-text-secondary";

/**
 * "What's going on?" in full (R68), in place: under the one-line summary in
 * the sheet on a phone and in the pane beside the session on a wide screen.
 */
export function SessionGoingOn({
  machine,
  tab,
  startOpen = false,
}: {
  machine: string;
  tab: string;
  /** The person asked for it already: it opens with its answer. */
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  // The end of the last visit is read once: looking at the answer is a visit too.
  const [since] = useState(() =>
    typeof window === "undefined" ? null : lastVisitEnd(localStorage, visitKey(machine, tab)),
  );
  const timeZone = useSessionTimeZone();
  const query = new URLSearchParams({ ...(since ? { since: String(since) } : {}), machine, tab });
  const { data, loading, error, refetch } = useFetch<{ goingOn: GoingOn }>(
    open ? `/api/terminal/going-on?${query}` : null,
  );
  const when = (iso: string) => formatViewerDateTime(iso, timeZone);

  if (!open)
    return (
      <button type="button" className="ui-btn-secondary w-full" onClick={() => setOpen(true)}>
        See everything about it
      </button>
    );
  const g = data?.goingOn;
  if (!g)
    return error && !loading ? (
      <div className="flex flex-col gap-2">
        <p className={quiet}>This could not be read just now.</p>
        <button type="button" className="ui-btn-secondary self-start" onClick={refetch}>
          Try again
        </button>
      </div>
    ) : (
      <p className={quiet} role="status">
        Reading what happened…
      </p>
    );
  return (
    <div className="flex flex-col gap-4" data-testid="session-going-on">
      <p className="text-sm font-medium text-text-primary">{g.name}</p>
      <Part title="Needs you">
        {g.needs.length > 0 ? (
          <Lines lines={g.needs} when={when} />
        ) : (
          <p className={quiet}>Nothing in the Inbox for this project.</p>
        )}
      </Part>
      <Part title={g.sinceVisit ? "While you were away" : "In the last day"}>
        {g.away.length > 0 ? (
          <Lines lines={g.away} when={when} />
        ) : (
          <p className={quiet}>No work finished since {when(g.since)}.</p>
        )}
        {g.awayMore > 0 && (
          <Link href="/activity" className="ui-dpanel-more">
            {g.awayMore} more in Activity
          </Link>
        )}
      </Part>
      <Part title="Where it fits">
        {g.fits ? (
          <Lines lines={[g.fits]} when={when} />
        ) : (
          <p className={quiet}>It was not started for an item of a plan.</p>
        )}
        {g.why && <p className={quiet}>Why now: {g.why}</p>}
      </Part>
      {g.next.length > 0 && (
        <Part title="What comes next">
          <Lines lines={g.next} when={when} />
        </Part>
      )}
      <Part title="Health">
        <dl className="ui-pane-facts">
          {g.health.map((h) => (
            <div key={h.label}>
              <dt>{h.label}</dt>
              <dd>
                {h.value}
                {h.note && <span className="ui-session-details-means">{h.note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </Part>
      <p className="flex flex-wrap items-center gap-x-3 text-xs text-text-tertiary">
        <span>
          Read {when(g.readAt)}, from the sessions, the Inbox, the plan and GitHub.
          {g.unread.length > 0 && ` Not read this time: ${g.unread.join(", ")}.`}
        </span>
        <button type="button" className="ui-dpanel-more" onClick={refetch} disabled={loading}>
          Read again
        </button>
      </p>
    </div>
  );
}
