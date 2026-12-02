"use client";

import Link from "next/link";
import { ChevronDown, ChevronLeft, MoreVertical } from "lucide-react";
import type { TerminalViewMode } from "@/config/terminal-modes";
import { cn } from "@/lib/utils";
import { sessionStateWord, type SessionCanonicalState } from "@/lib/session-primary-action";
import { CANONICAL_STATE_DOT } from "./session-status-dot";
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
  // The view's stream is late (the screen, or the conversation shown from
  // its last copy); what the session is doing is `sessionState`, which wins
  // whenever it is known.
  stalled: "reconnecting",
  idle: "no session",
};

/**
 * The phone's header, shaped like every chat app's: back · the conversation's
 * name · ⋮, with how it is shown (Claude | Terminal) as a thin pill under it.
 *
 * What it replaced: a scrolling row of session tabs with a "+" beside it, the
 * view switch stretched to a full-width second row, a full-screen button and,
 * above it all, the app's own top bar and bottom tabs — five bands of chrome
 * around a terminal (owner, 2026-10-19: "spaghetti UI"). The app bars now step
 * aside while a session is open (useImmersiveChat), so "back" is the way out.
 *
 * The name says which session you are in; its second line says what runs it
 * and where, and how many others are open. A tap on it lists them all, with
 * "New session" — the sheet, not a row of tabs that ran off the edge.
 */
export function TerminalMobileHeader({
  title,
  agent,
  state,
  sessionState = null,
  builder,
  sessionCount = 0,
  backHref,
  onOpenSheet,
  onOpenMore,
  moreHasExplain = false,
  view,
  onViewChange,
  viewOptions,
}: {
  title: string;
  agent?: string | null;
  state: TerminalLiveState;
  /** What the session is doing, in the run-status SSOT's words — the same
   *  value the primary button follows (lib/session-primary-action). */
  sessionState?: SessionCanonicalState;
  /** Where it runs, as the sheet names it ("Cloud builder"). */
  builder?: string | null;
  /** Sessions open here, this one included. */
  sessionCount?: number;
  /** Where "back" goes; omitted, there is no back button. */
  backHref?: string;
  onOpenSheet: () => void;
  /** The "⋮" sheet: full screen, display, feedback. */
  onOpenMore?: () => void;
  /** The "⋮" sheet also offers "What's going on?" (only while the chip
   *  above the box is not on screen). */
  moreHasExplain?: boolean;
  /** Conversation ↔ raw terminal, when the session's agent supports the
   *  conversation view. */
  view?: TerminalViewMode;
  onViewChange?: (view: TerminalViewMode) => void;
  /** Which views the switch offers (TerminalViewSwitch). */
  viewOptions?: ViewOptions;
}) {
  const word = sessionStateWord(sessionState);
  const dotWords = word ?? STATE_LABEL[state];
  const others = sessionCount > 1 ? `${sessionCount} sessions` : null;
  // The count before the builder: at 320px the line truncates, and that
  // there are other sessions is the part a person cannot otherwise see.
  // With no session open the title already IS the builder's name.
  const where =
    builder && builder.toLowerCase() !== title.toLowerCase() ? lowerFirst(builder) : null;
  // While the screen on show is the remembered one (or nothing yet), the
  // second line says so — the words that used to float over the output.
  // What it is doing comes right after who runs it, in words: the dot alone
  // left "is anything running?" to anyone who knew the colours (2026-11-12).
  const doing = word;
  // A known state is said even while the view connects: one answer to "is it
  // working?" in every view, never "connecting…" here and "Working" there.
  const subtitle = (
    state === "connecting" && !doing ? [agent, "connecting…"] : [agent, doing, others, where]
  )
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="ui-term-mhead">
      <div className="ui-term-mhead-row">
        {backHref ? (
          <Link href={backHref} className="ui-term-mhead-ghost" aria-label="Back to Home">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
        ) : (
          <span className="ui-term-mhead-ghost" aria-hidden="true" />
        )}
        <button
          type="button"
          className="ui-term-mhead-btn"
          onClick={onOpenSheet}
          aria-haspopup="dialog"
          aria-label={`${title} — ${dotWords}. Sessions, where it runs and the agent`}
        >
          <span className="ui-term-mhead-name">
            <span
              className={cn(
                sessionState ? CANONICAL_STATE_DOT[sessionState] : DOT_CLASS[state],
                "shrink-0",
              )}
              aria-hidden="true"
              title={dotWords}
            />
            <span className="ui-term-mhead-title">{title}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
          </span>
          {subtitle && <span className="ui-term-mhead-sub">{subtitle}</span>}
        </button>
        {onOpenMore ? (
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
        ) : (
          <span className="ui-term-mhead-ghost" aria-hidden="true" />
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
      {/* No feedback button here: the widget's own edge tab is on this page
          (data-fc-place="tab" in (app)/terminal/page.tsx), and a second way to
          the same panel read as a second, unexplained thing. */}
    </div>
  );
}

function lowerFirst(words: string): string {
  return words.charAt(0).toLowerCase() + words.slice(1);
}
