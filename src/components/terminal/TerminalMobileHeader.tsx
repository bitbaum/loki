"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { HeaderFeedbackLauncher } from "@/components/shell/FeedbackWidgetContext";
import { ChevronDown, ChevronLeft, MoreVertical } from "lucide-react";
import type { TerminalViewMode } from "@/config/terminal-modes";
import { cn } from "@/lib/utils";
import { SESSION_STATUS_WORDS, type SessionStatus } from "@/lib/terminal-session-status";
import { SESSION_STATUS_DOT } from "./session-status-dot";
import { TerminalViewSwitch, type ViewOptions } from "./TerminalViewSwitch";

export type TerminalLiveState = "live" | "connecting" | "stalled" | "idle";

const DOT_CLASS: Record<TerminalLiveState, string> = {
  live: "ui-term-live-dot ui-term-live-dot-on",
  connecting: "ui-term-live-dot ui-term-live-dot-pending",
  stalled: "ui-term-live-dot ui-term-live-dot-warn",
  idle: "ui-term-live-dot",
};

const STATE_LABEL: Record<TerminalLiveState, string> = {
  live: "live",
  connecting: "connecting",
  stalled: "reconnecting…",
  idle: "no session",
};

/**
 * The phone's session header: ONE row — back · the project, with its task
 * and state on a second line · who is signed in (a chip) · feedback · ⋮ —
 * and the Chat | Terminal toggle as a small pill under it.
 *
 * 6 Dec 2026 (owner, on a phone): a five-row sign-in card sat above this
 * header and the feedback widget's "Paused" tab sat over the transcript.
 * Both are now icons in this row; nothing is drawn above it. The name is
 * the button that lists the sessions (the sheet), so the second line no
 * longer counts them or names the builder: it says what this one is doing.
 */
export function TerminalMobileHeader({
  title,
  agent,
  runsOn = null,
  state,
  status = null,
  activityLabel,
  backHref,
  onOpenSheet,
  onOpenMore,
  moreHasExplain = false,
  view,
  onViewChange,
  viewOptions,
  extra,
}: {
  /** The session's name: "Heidi · drills and verb forms" reads as the
   *  project with its task on the line under it. */
  title: string;
  agent?: string | null;
  /** "Codex · gpt-5.2 · medium", when the session index knows it. */
  runsOn?: string | null;
  state: TerminalLiveState;
  /** What the session is doing, once the connection to it is live. */
  status?: SessionStatus | null;
  activityLabel?: string;
  /** Kept for callers; the sheet names the builder and the other sessions. */
  builder?: string | null;
  sessionCount?: number;
  /** Where "back" goes; omitted, there is no back button. */
  backHref?: string;
  onOpenSheet: () => void;
  /** The "⋮" sheet: full screen, display. */
  onOpenMore?: () => void;
  /** The "⋮" sheet also offers "What's going on?". */
  moreHasExplain?: boolean;
  view?: TerminalViewMode;
  onViewChange?: (view: TerminalViewMode) => void;
  viewOptions?: ViewOptions;
  /** Page-level chips for the row (who is signed in). */
  extra?: ReactNode;
}) {
  // A status this build has no words for falls back to the connection's.
  const dotWords =
    activityLabel ??
    (state === "live" && status ? SESSION_STATUS_WORDS[status] : null) ??
    STATE_LABEL[state];
  const split = title.indexOf(" · ");
  const name = split > 0 ? title.slice(0, split) : title;
  const task = split > 0 ? title.slice(split + 3) : null;
  // State first: at 390px the line truncates, and the task can be long.
  // Nothing open: the title already says where you are; no second line.
  // One state at a time: Connecting while the screen is opening, never
  // Connecting beside Ready or Working from a session that is not live yet.
  const line =
    state === "connecting"
      ? "Connecting…"
      : state === "stalled"
        ? "Reconnecting…"
        : (activityLabel ?? capital(dotWords));
  const subtitle =
    state === "idle" ? "" : [line, runsOn ?? agent, task].filter(Boolean).join(" · ");
  return (
    <div className="ui-term-mhead">
      <div className="ui-term-mhead-row">
        {backHref ? (
          <Link href={backHref} className="ui-term-mhead-ghost" aria-label="Back to Inbox">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
        ) : null}
        <button
          type="button"
          className="ui-term-mhead-btn"
          onClick={onOpenSheet}
          aria-haspopup="dialog"
          aria-label={`${title} — ${dotWords}. Other sessions and a new one`}
        >
          <span className="ui-term-mhead-name">
            <span
              className={cn(
                state === "live" && status ? SESSION_STATUS_DOT[status] : DOT_CLASS[state],
                "shrink-0",
              )}
              aria-hidden="true"
              title={dotWords}
            />
            <span className="ui-term-mhead-title">{name}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
          </span>
          {subtitle && <span className="ui-term-mhead-sub">{subtitle}</span>}
        </button>
        {extra}
        <HeaderFeedbackLauncher />
        {onOpenMore && (
          <button
            type="button"
            className="ui-term-mhead-ghost"
            onClick={onOpenMore}
            aria-haspopup="dialog"
            aria-label={
              moreHasExplain
                ? "More: what's going on, full screen, text size"
                : "More: full screen, text size"
            }
          >
            <MoreVertical className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {onViewChange && view && (
        <TerminalViewSwitch
          view={view}
          onViewChange={onViewChange}
          agentLabel={agent}
          {...viewOptions}
        />
      )}
    </div>
  );
}

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
