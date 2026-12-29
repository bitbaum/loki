"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Globe, Info, SquareTerminal } from "lucide-react";
import type { FixTarget } from "@/lib/browser-fix";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { cn } from "@/lib/utils";
import { ColumnResizer, useColumnWidth } from "@/components/ui/ColumnResizer";
import { WorkspaceRightCanvas } from "@/components/workspace/WorkspaceRightCanvas";
import { getLokiDesktop } from "@/components/desktop/types";
import { useDesktopOverlayOpen } from "@/lib/desktop-overlay-bus";
import type { TerminalTransport } from "./terminal-transport";
import { TerminalView } from "./TerminalView";
import type { useTerminalFont } from "@/hooks/use-terminal-font";
import { TerminalSidebar, type MachineStatus } from "./TerminalSidebar";
import type { TerminalLiveState } from "./TerminalMobileHeader";
import type { BuilderPresenceSnapshot } from "@/hooks/use-builder-presence";
import type { TerminalSource } from "@/config/terminal-modes";

type MonitorView = "details" | "browser" | "terminal";

const MONITOR_OPEN_KEY = "loki.terminal.monitor.open";
/** Both dividers drag (G, 7 Dec 2026); the session keeps room to read. */
const SIDE = { key: "loki.terminal.width.sessions.v2", initial: 480, min: 400 } as const;
const PANE = { key: "loki.terminal.width.pane", initial: 420, min: 300 } as const;
const MAIN_MIN = 352;
/** The grid's gap (gap-3); each divider fills one. */
const GAP = 12;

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
    /** What the open session is (SessionDetails); null with none open. */
    details: ReactNode;
    /** The session's transport, for the terminal mirror; null with none open. */
    transport: TerminalTransport | null;
    /** The middle shows the conversation: the Monitor may show the terminal. */
    mirror: boolean;
    font: ReturnType<typeof useTerminalFont>;
    /** "Open the browser" was pressed in the page (or its link was opened). */
    browserAsked: boolean;
    closeBrowser: () => void;
    /** The open session, for the browser's "Fix this". */
    fix?: FixTarget;
  };
}) {
  const [open, setOpen] = useLocalStorageState<boolean>(
    MONITOR_OPEN_KEY,
    true,
    (v) => (v ? "1" : "0"),
    (raw) => raw !== "0",
  );
  const [picked, setPicked] = useState<MonitorView>("details");
  const shell = useRef<HTMLDivElement>(null);
  const [sideStored, setSide] = useColumnWidth(SIDE.key, SIDE.initial);
  const side = Math.max(SIDE.min, sideStored);
  const [pane, setPane] = useColumnWidth(PANE.key, PANE.initial);
  const canMirror = monitor.mirror && monitor.transport !== null;
  const overlayPaused = useDesktopOverlayOpen();
  // On Loki Desktop we always have native WebContentsView tabs even without cloud browser.
  const hasNativeDesktop = Boolean(getLokiDesktop()?.browserTabs);
  const cloud = sidebar.status.cloud;
  const browserHere = hasNativeDesktop || cloud === "online" || cloud === "offline";
  // The pane opens on what the session is. The browser is one press away: it
  // was the default and stood empty beside every session.
  const offered: Record<MonitorView, boolean> = {
    details: Boolean(monitor.details),
    terminal: canMirror,
    browser: browserHere,
  };
  const asked = monitor.browserAsked && browserHere;
  const view: MonitorView | null = asked
    ? "browser"
    : offered[picked]
      ? picked
      : offered.details
        ? "details"
        : null;
  const paneShown = (asked || open) && view !== null;
  const closePane = () => {
    if (asked) monitor.closeBrowser();
    setOpen(false);
  };

  useEffect(() => {
    const sub = getLokiDesktop()?.onDesktopCommand;
    if (!sub) return;
    return sub((cmd) => {
      if (cmd === "toggle-browser-pane") setOpen((v) => !v);
    });
  }, [setOpen]);
  // The pane's switches sit at the right of the session's header, as icons
  // (Claude's own app: terminal, browser, files beside the title). Pressing
  // the one already shown closes the pane; pressing another shows it.
  const paneButton = (id: MonitorView, label: string, Icon: typeof Globe) => {
    const on = paneShown && view === id;
    return (
      <button
        type="button"
        className={cn("ui-term-pane-icon", on && "ui-term-pane-icon-on")}
        aria-pressed={on}
        aria-label={on ? `Hide the ${label.toLowerCase()}` : `Show the ${label.toLowerCase()}`}
        title={label}
        onClick={() => {
          if (on) return closePane();
          if (asked) monitor.closeBrowser();
          setPicked(id);
          setOpen(true);
        }}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  };

  // What is left for one column once the session and the other keep theirs.
  const room = (other: number) => () =>
    (shell.current?.clientWidth ?? 1280) - other - MAIN_MIN - GAP * (paneShown ? 2 : 1);
  const columns = {
    ...style,
    "--term-side": `${side}px`,
    "--term-pane": `${pane}px`,
  } as React.CSSProperties;

  return (
    <div
      ref={shell}
      className={cn("ui-term-shell", !paneShown && "ui-term-shell-no-monitor")}
      style={columns}
    >
      <TerminalSidebar {...sidebar} />
      <ColumnResizer
        label="Sessions"
        side="start"
        width={side}
        onWidth={setSide}
        initial={SIDE.initial}
        min={SIDE.min}
        max={room(paneShown ? pane : 0)}
        style={{ left: side }}
      />
      <div className="ui-term-shell-main">
        <div className="ui-term-shell-header">
          {session && <WideSessionHeader {...session} />}
          <div
            className="ml-auto flex shrink-0 items-center gap-0.5"
            role="group"
            aria-label="Side pane"
          >
            {offered.details && paneButton("details", "Details", Info)}
            {canMirror && paneButton("terminal", "Terminal", SquareTerminal)}
            {browserHere && paneButton("browser", "Browser", Globe)}
          </div>
        </div>
        {column}
      </div>
      {paneShown && (
        <ColumnResizer
          label="Side pane"
          side="end"
          width={pane}
          onWidth={setPane}
          initial={PANE.initial}
          min={PANE.min}
          max={room(side)}
          style={{ right: pane }}
        />
      )}
      {paneShown && view === "details" && (
        <aside className="ui-term-monitor" aria-label="This session">
          {monitor.details}
        </aside>
      )}
      {paneShown && view !== "details" && (
        <aside className="ui-term-monitor" aria-label="Workspace right pane">
          <WorkspaceRightCanvas
            key={view}
            initialMode={
              view === "terminal" ? "terminal" : hasNativeDesktop ? "new-tab" : "browser"
            }
            overlayPaused={overlayPaused}
            onClose={closePane}
            fix={monitor.fix}
            terminalSlot={
              canMirror && monitor.transport ? (
                <TerminalView
                  transport={monitor.transport}
                  fill
                  font={monitor.font}
                  compactChrome
                />
              ) : undefined
            }
          />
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
  where,
  state,
  bar,
}: {
  title: string;
  /** AI tool, computer, folder and branch: what a message here reaches. */
  where: string;
  state: TerminalLiveState;
  bar: ReactNode;
}) {
  return (
    <>
      <div className="ui-term-shell-name">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium text-text-primary">{title}</h2>
          {where && <p className="ui-term-where">{where}</p>}
        </div>
        {LIVE_WORD[state] && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-text-tertiary">
            <span className={LIVE_DOT[state]} aria-hidden="true" />
            {LIVE_WORD[state]}
          </span>
        )}
      </div>
      <div className="ui-term-shell-switches">{bar}</div>
    </>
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
