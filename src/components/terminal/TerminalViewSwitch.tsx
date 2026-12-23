"use client";

import { Globe, MessagesSquare, TerminalSquare } from "lucide-react";
import type { TerminalViewMode } from "@/config/terminal-modes";

/**
 * Chat | Terminal | Browser — how the session is SHOWN. One control holding
 * every choice, drawn in every view, at every width.
 *
 * All are named for what you SEE, never for who is running: the agent is
 * already named once, under the session's name in the header ("Claude ·
 * cloud builder"). The first choice was named after the agent until
 * 2026-10-19, so the page read "Terminal" over a pill reading "Claude |
 * Terminal" — two kinds of word side by side. An agent with no chat view
 * gets no Chat choice: the terminal is how it is shown.
 *
 * Browser is the builder's own browser (the Screen): the agent drives it,
 * you watch and take over — the pane a coding agent's app opens beside the
 * conversation. Offered only where the builder has one for you. Where there
 * is room it opens beside the session, and Chat and Terminal then change the
 * session's side only (R59).
 *
 * Tapping the view you are already in goes back, so every tap changes the
 * screen: Chat ↔ Terminal flip, and Browser returns to the session view. As
 * a plain segmented control a second tap on "Terminal" did nothing at all,
 * which was reported (2026-10-20) as a button that does not toggle the pane.
 */
export type ViewOptions = {
  chat?: boolean;
  browser?: boolean;
  sessionView?: "chat" | "terminal";
  /** The browser is open beside the session: both are shown at once. */
  beside?: boolean;
};

export function TerminalViewSwitch({
  view,
  onViewChange,
  agentLabel,
  chat = true,
  browser = false,
  sessionView,
  beside = false,
}: {
  view: TerminalViewMode;
  onViewChange: (view: TerminalViewMode) => void;
  /** The agent running in this session ("Claude"), for the hint only. */
  agentLabel?: string | null;
  /** Whether this agent has a conversation view. */
  chat?: boolean;
  /** Whether the builder offers its browser here. */
  browser?: boolean;
  /** Where a second tap on Browser returns to. */
  sessionView?: "chat" | "terminal";
  beside?: boolean;
}) {
  const agent = agentLabel?.trim() || "the agent";
  const views = [
    ...(chat
      ? [
          {
            id: "chat" as const,
            label: "Chat",
            Icon: MessagesSquare,
            hint: `Talk to ${agent} — the session as messages, not a terminal screen`,
          },
        ]
      : []),
    {
      id: "terminal" as const,
      label: "Terminal",
      Icon: TerminalSquare,
      hint: "The raw terminal screen",
    },
    ...(browser
      ? [
          {
            id: "browser" as const,
            label: "Browser",
            Icon: Globe,
            hint: "The builder's browser — watch the agent use it, tap to take over",
          },
        ]
      : []),
  ] satisfies { id: TerminalViewMode; label: string; Icon: typeof Globe; hint: string }[];
  if (views.length < 2) return null;
  const shown = (id: TerminalViewMode) =>
    view === id || (beside && id === (sessionView ?? (chat ? "chat" : "terminal")));
  const back = (id: TerminalViewMode): TerminalViewMode => {
    if (id === "browser") return sessionView ?? (chat ? "chat" : "terminal");
    if (!chat) return browser && !beside ? "browser" : id;
    return id === "chat" ? "terminal" : "chat";
  };
  return (
    <div className="ui-term-views" role="group" aria-label="Show this session as">
      {views.map(({ id, label, Icon, hint }) => (
        <button
          key={id}
          type="button"
          className={shown(id) ? "ui-term-view-active" : "ui-term-view"}
          aria-pressed={shown(id)}
          title={shown(id) ? `${hint} — tap again to switch back` : hint}
          onClick={() => onViewChange(shown(id) ? back(id) : id)}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
