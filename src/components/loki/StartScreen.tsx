"use client";

import Link from "next/link";
import { CalendarDays, ChevronDown, Monitor, Plus } from "lucide-react";
import { useState } from "react";
import { useStatus } from "@/hooks/use-status";
import { useCurrentMachine } from "@/hooks/use-current-machine";
import { screenHref } from "@/lib/machines/machine-href";
import { useLocalNow } from "@/hooks/use-local-now";
import { APP_LOCALE } from "@/lib/constants/locale";
import { shortTimeAgo } from "@/lib/dates";
import { deriveThreadState } from "@/lib/loki/thread-state";
import { List, ListRow } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { BuildSuggestions } from "./BuildSuggestions";
import { StartToday } from "./StartToday";
import { rowProject, stateInputOf } from "./ThreadRail";
import type { ConversationSummary } from "./types";

/** Threads offered for resuming. Three rows and two suggestions fit between
 *  the greeting and the composer on a 390×844 phone; the rest of the chats are
 *  one tap away in "All". */
const RESUME_LIMIT = 3;

/**
 * What a fresh /loki shows. It is the home after sign-in, so it answers what a
 * person comes to ask (redesign PRD R134-13.2): the one thing to do next, what
 * runs now and where, what needs them, how far their projects are. Then the
 * chats to go on with, and the box to ask or send work.
 */
/**
 * The way into the day, named for the reader's hour. /loki became the home
 * after sign-in (2026-11-01), and the day — what needs you, habits,
 * commitments — stayed on its own page (2026-10-21), so the page a person lands on
 * every morning said nothing about the morning (owner, 2026-11-12: "it could
 * tell what time it is and say what's today and let's start my day"). It is the
 * link on "Needs you" and opens the Inbox, which took over what needs you when
 * Today was folded into it (22 Dec 2026).
 */
export function dayRowTitle(hour: number): string {
  if (hour >= 5 && hour < 12) return "Start my day";
  if (hour >= 12 && hour < 17) return "My day";
  return "Wrap up my day";
}

/** "Thursday 12 November · 07:20", in the app's locale. */
export function startDateLine(now: Date): string {
  const day = now.toLocaleDateString(APP_LOCALE, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = now.toLocaleTimeString(APP_LOCALE, { hour: "2-digit", minute: "2-digit" });
  return `${day} · ${time}`;
}

export function StartScreen({
  conversations,
  loading,
  error,
  onRetry,
  onResume,
  onBrowseAll,
  onBuild,
  railPinned,
}: {
  conversations: ConversationSummary[];
  loading: boolean;
  /** The chat list did not load: said here, not only inside the drawer, or
   *  an empty Recent reads as "you have no chats". */
  error?: string | null;
  onRetry?: () => void;
  onResume: (id: string) => void;
  onBrowseAll: () => void;
  /** A "Build next" suggestion was tapped: send it, scoped to its project. */
  onBuild: (prompt: string, project: string | null) => void;
  /** The rail is pinned. From 1024px up it is on screen, listing these very
   *  threads, so "Recent" is hidden there. */
  railPinned: boolean;
}) {
  // When the rail is open it owns resuming — the same threads twice side by
  // side is noise. The list is still rendered and hidden with CSS from the
  // rail's breakpoint up: deciding it in JS needed the viewport, which the
  // server does not know, so every desktop load drew "Recent" and then took
  // it away (the start screen went 501px to 238px tall under the eye).
  const recent = conversations.slice(0, RESUME_LIMIT);
  // The reader's clock, after mount: the server's is UTC (hooks/use-local-now).
  const now = useLocalNow();

  const { status, stale } = useStatus();
  const here = useCurrentMachine();
  const screens = stale
    ? []
    : (status?.screens ?? []).filter((screen) => screen.id !== here?.machineId);
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="ui-loki-start md:pb-4">
      <header className="ui-loki-start-hello">
        <h1 className="ui-loki-start-title">What are we working on?</h1>
        <Link className="ui-btn-primary min-h-11" href="/terminal?new=1" prefetch={false}>
          <Plus aria-hidden size={18} /> New session
        </Link>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {screens.slice(0, 2).map((screen) => (
            <Link
              key={screen.id}
              href={screenHref(screen.id)}
              prefetch={false}
              className="ui-loki-home-action max-w-full"
              title={`View ${screen.name}’s screen`}
            >
              <span className="ui-dot ui-dot-positive shrink-0" aria-hidden />
              <span className="truncate">View {screen.name}</span>
            </Link>
          ))}
          <Link className="ui-loki-home-action" href="/compute" title="View or control a computer">
            <Monitor aria-hidden size={18} /> Compute
          </Link>
          <button
            type="button"
            className="ui-loki-home-action"
            aria-expanded={expanded}
            aria-controls="loki-day"
            onClick={() => setExpanded(!expanded)}
          >
            <CalendarDays aria-hidden size={18} /> Today
            <ChevronDown aria-hidden size={15} className={expanded ? "rotate-180" : ""} />
          </button>
        </div>
      </header>
      <div id="loki-day" hidden={!expanded}>
        {expanded && (
          <>
            <p className="ui-loki-start-date">{now ? startDateLine(now) : "\u00a0"}</p>
            <StartToday dayLabel={now ? dayRowTitle(now.getHours()) : "Open the Inbox"} />
            <BuildSuggestions onSend={onBuild} variant="rows" limit={2} />
          </>
        )}
      </div>

      {!loading && error && conversations.length === 0 && (
        <div className="ui-loki-start-section gap-2" role="alert">
          <p className="ui-loki-convo-meta mb-0">Couldn&rsquo;t load your chats.</p>
          {onRetry && (
            <button type="button" className="ui-btn-chip self-start" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}

      {recent.length > 0 && (
        <nav
          aria-labelledby="loki-recent"
          className={
            railPinned ? "ui-loki-start-section md:hidden" : "ui-loki-start-section max-md:hidden"
          }
        >
          <SectionHeading
            id="loki-recent"
            title="Recent"
            right={
              conversations.length > RESUME_LIMIT ? (
                <button type="button" className="ui-section-link" onClick={onBrowseAll}>
                  All chats
                </button>
              ) : undefined
            }
          />
          <List>
            {/* The rail's row, minus its menu: the same chat drawn the same
                way one tap apart (owner audit, 2026-11-12). */}
            {recent.map((convo) => {
              const line = [
                deriveThreadState(stateInputOf(convo)).label || null,
                rowProject(convo.title, convo.projectKeys[0]),
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <ListRow
                  key={convo.id}
                  onClick={() => onResume(convo.id)}
                  title={convo.title}
                  secondary={line || undefined}
                  trailing={shortTimeAgo(Date.parse(convo.updatedAt))}
                />
              );
            })}
          </List>
        </nav>
      )}
    </div>
  );
}
