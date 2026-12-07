"use client";

import { useState, type ReactNode } from "react";
import { Globe, PanelRightClose, PanelRightOpen, SquareTerminal } from "lucide-react";
import { ScreenPane } from "@/components/screen/ScreenPane";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { cn } from "@/lib/utils";
import type { TerminalTransport } from "./terminal-transport";
import { TerminalView } from "./TerminalView";
import type { useTerminalFont } from "@/hooks/use-terminal-font";
import { TerminalSidebar, type MachineStatus } from "./TerminalSidebar";
import type { TerminalLiveState } from "./TerminalMobileHeader";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import type { TerminalSource } from "@/config/terminal-modes";

type MonitorView = "browser" | "terminal";

const MONITOR_OPEN_KEY = "loki.terminal.monitor.open";

/**
 * The Terminal on a wide screen, laid out the way a coding agent's own app is
 * (G, 7 Dec 2026: "copy the way Claude Code works"): every session on the
 * left, the session in the middle with one box under it, and a Monitor on the
 * right that shows what the agent is doing — its browser, or the raw terminal
 * while the middle shows the conversation.
 *
 * It replaced a pill row, a tab strip, a Loki side panel with a second text
 * box, and a Browser view that took the session's place.
 */
export function TerminalWideShell({
  style,
  sidebar,
  session,
  column,
  monitor,
}: {
  style?: React.CSSProperties;
  sidebar: React.ComponentProps<typeof TerminalSidebar>;
  /** The open session's name, state and switches; null with nothing open. */
  session: React.ComponentProps<typeof WideSessionHeader> | null;
  /** The session itself: body, keys, the one box. */
  column: ReactNode;
  monitor: {
    /** The session's transport, for the terminal mirror; null with none open. */
    transport: TerminalTransport | null;
    /** The middle shows the conversation: the Monitor may show the terminal. */
    mirror: boolean;
    font: ReturnType<typeof useTerminalFont>;
  };
}) {
  const [open, setOpen] = useLocalStorageState<boolean>(
    MONITOR_OPEN_KEY,
    true,
    (v) => (v ? "1" : "0"),
    (raw) => raw !== "0",
  );
  const [picked, setPicked] = useState<MonitorView>("browser");
  const canMirror = monitor.mirror && monitor.transport !== null;
  const view: MonitorView = picked === "terminal" && canMirror ? "terminal" : "browser";
  const toggle = (
    <button
      type="button"
      className="ui-term-monitor-toggle"
      onClick={() => setOpen(!open)}
      aria-pressed={open}
      aria-label={open ? "Hide the Monitor" : "Show the Monitor"}
      title={open ? "Hide the Monitor" : "Show the Monitor"}
    >
      {open ? (
        <PanelRightClose className="h-4 w-4" aria-hidden="true" />
      ) : (
        <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <div className={cn("ui-term-shell", !open && "ui-term-shell-no-monitor")} style={style}>
      <TerminalSidebar {...sidebar} />
      <div className="ui-term-shell-main">
        <div className="ui-term-shell-header">
          <div className="min-w-0 flex-1">{session && <WideSessionHeader {...session} />}</div>
          {!open && toggle}
        </div>
        {column}
      </div>
      {open && (
        <aside className="ui-term-monitor" aria-label="Monitor">
          <div className="ui-term-monitor-head">
            <span className="ui-term-monitor-title">Monitor</span>
            <div className="ui-term-views" role="tablist" aria-label="What the Monitor shows">
              <button
                type="button"
                role="tab"
                aria-selected={view === "browser"}
                className={view === "browser" ? "ui-term-view-active" : "ui-term-view"}
                onClick={() => setPicked("browser")}
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                Browser
              </button>
              {canMirror && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === "terminal"}
                  className={view === "terminal" ? "ui-term-view-active" : "ui-term-view"}
                  onClick={() => setPicked("terminal")}
                >
                  <SquareTerminal className="h-3.5 w-3.5" aria-hidden="true" />
                  Terminal
                </button>
              )}
            </div>
            {toggle}
          </div>
          <div className="ui-term-monitor-body">
            {view === "terminal" && monitor.transport ? (
              <TerminalView transport={monitor.transport} fill font={monitor.font} compactChrome />
            ) : (
              <ScreenPane />
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

const LIVE_WORD: Record<TerminalLiveState, string> = {
  live: "Live",
  connecting: "Connecting…",
  stalled: "Not responding",
  idle: "",
};

const LIVE_DOT: Record<TerminalLiveState, string> = {
  live: "ui-term-live-dot ui-term-live-dot-on",
  connecting: "ui-term-live-dot ui-term-live-dot-pending",
  stalled: "ui-term-live-dot ui-term-live-dot-warn",
  idle: "ui-term-live-dot",
};

/** The session's one header row: its name and state, then its switches. */
export function WideSessionHeader({
  title,
  state,
  bar,
}: {
  title: string;
  state: TerminalLiveState;
  bar: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <h1 className="truncate text-sm font-medium text-text-primary">{title}</h1>
      {LIVE_WORD[state] && (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-text-tertiary">
          <span className={LIVE_DOT[state]} aria-hidden="true" />
          {LIVE_WORD[state]}
        </span>
      )}
      <div className="ml-auto">{bar}</div>
    </div>
  );
}

/** Each machine's state for the sidebar's group headings, from presence. */
export function machineStatuses(
  presence: Pick<BuilderPresenceSnapshot, "builderPresence" | "cloudBuilderAllowed">,
): Partial<Record<TerminalSource, MachineStatus>> {
  const p = presence.builderPresence;
  return {
    cloud:
      presence.cloudBuilderAllowed === false
        ? "private"
        : p
          ? p.cloud
            ? "online"
            : "offline"
          : "unknown",
    machine: p ? (p.local ? "online" : "offline") : "unknown",
  };
}
