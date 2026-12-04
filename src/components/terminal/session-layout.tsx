"use client";

import type { TerminalSessionView, TerminalViewMode } from "@/config/terminal-modes";
import { ScreenPane } from "@/components/screen/ScreenPane";
import type { useTerminalView } from "./use-terminal-view";
import type { ViewOptions } from "./TerminalViewSwitch";

/**
 * What the session shows, and where — one decision for the switch, the body
 * and the column beside it.
 *
 * Where there is room (lg+) the builder's browser opens BESIDE the session, as
 * a coding agent's app does, in the column the Loki rail uses otherwise; on a
 * phone it takes the session's place. `bodyView` is what the main column
 * draws; `view` is what the switch says.
 */
export function sessionLayout(
  termView: ReturnType<typeof useTerminalView>,
  /** A shell, or a session whose builder sends no conversation. */
  forceTerminal: boolean,
  chatAvailable: boolean,
  wide: boolean,
): {
  view: TerminalViewMode;
  bodyView: TerminalViewMode;
  browserBeside: boolean;
  switchViews: ViewOptions;
  canSwitchView: boolean;
} {
  const sessionView: TerminalSessionView = forceTerminal ? "terminal" : termView.sessionView;
  const browser = termView.browserAvailable && termView.view === "browser";
  const view: TerminalViewMode = browser ? "browser" : sessionView;
  const browserBeside = browser && wide;
  return {
    view,
    bodyView: browserBeside ? sessionView : view,
    browserBeside,
    switchViews: {
      chat: chatAvailable,
      browser: termView.browserAvailable,
      sessionView: chatAvailable ? sessionView : "terminal",
    },
    canSwitchView: chatAvailable || termView.browserAvailable,
  };
}

/** The browser in the column beside the session (lg+). */
export function BrowserBeside() {
  return (
    <div className="ui-term-split-browser" aria-label="The builder's browser">
      <ScreenPane />
    </div>
  );
}
