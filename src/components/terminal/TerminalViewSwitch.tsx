"use client";

import { Globe, MessagesSquare, TerminalSquare } from "lucide-react";
import type { TerminalViewMode } from "@/config/terminal-modes";
import { cn } from "@/lib/utils";

/**
 * Chat | Terminal | Browser — how the session is SHOWN. One control holding
 * every choice, drawn in every view, at every width.
 *
 * All are named for what you SEE, never for who is running: the agent is
 * already named once, under the session's name in the header ("Claude ·
 * cloud builder"). The first choice was named after the agent until
 * 2026-10-19, so the page read "Terminal" over a pill reading "Claude |
 * Terminal" — two kinds of word side by side. An agent with no chat view
 * (Grok, Codex today) gets no Chat choice: the terminal is how it is shown.
 *
 * Browser is the builder's own browser (the Screen): the agent drives it,
 * you watch and take over — the pane a coding agent's app opens beside the
 * conversation. Offered only where the builder has one for you.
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
};

export function TerminalViewSwitch({
  view,
  onViewChange,
  agentLabel,
  chat = true,
  browser = false,
  sessionView,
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
  const back = (id: TerminalViewMode): TerminalViewMode => {
    if (id === "browser") return sessionView ?? (chat ? "chat" : "terminal");
    if (!chat) return browser ? "browser" : id;
    return id === "chat" ? "terminal" : "chat";
  };
  return (
    <div className="ui-term-views" role="group" aria-label="Show this session as">
      {views.map(({ id, label, Icon, hint }) => (
        <button
          key={id}
          type="button"
          className={cn(view === id ? "ui-term-view-active" : "ui-term-view", "ui-tap-overlay")}
          aria-pressed={view === id}
          title={view === id ? `${hint} — tap again to switch back` : hint}
          onClick={() => onViewChange(view === id ? back(id) : id)}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
