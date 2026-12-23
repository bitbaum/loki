"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import {
  TERMINAL_BROWSER_STORAGE_KEY,
  TERMINAL_VIEW_STORAGE_KEY,
  chatViewSupported,
  type TerminalSessionView,
  type TerminalViewMode,
} from "@/config/terminal-modes";

/**
 * Chat, raw terminal, or the builder's browser for the attached session.
 * Chat is the default way to SEE a Claude session; the raw terminal is one tap
 * away and remembered once chosen. An agent that writes no Claude Code log
 * always gets the terminal.
 *
 * The browser is a third view, not a second page: the session's own view is
 * kept (`sessionView`) so a wide screen can show both side by side, and
 * leaving the browser returns to the view you came from. Offered only where
 * the builder has one for this person (`browserAvailable`).
 *
 * The deep link's `?view=chat|terminal|browser` wins: a "Watch" link opens the
 * view it names whatever was remembered, without overwriting the remembered
 * choice — until the reader flips the switch, which is then saved as usual.
 */
export function useTerminalView(agentId: string | null, browserAvailable = false) {
  const requested = useSearchParams().get("view");
  const [linked, setLinked] = useState<TerminalViewMode | null>(() =>
    requested === "chat" || requested === "terminal" || requested === "browser" ? requested : null,
  );
  const [pref, setPref] = useLocalStorageState<TerminalSessionView>(
    TERMINAL_VIEW_STORAGE_KEY,
    "chat",
    (v) => v,
    (raw) => (raw === "terminal" ? "terminal" : "chat"),
  );
  const [browserPref, setBrowserPref] = useLocalStorageState<boolean>(
    TERMINAL_BROWSER_STORAGE_KEY,
    false,
    (v) => (v ? "1" : "0"),
    (raw) => raw === "1",
  );
  const chatAvailable = chatViewSupported(agentId);
  const sessionPick: TerminalSessionView =
    linked === "chat" || linked === "terminal" ? linked : pref;
  const sessionView: TerminalSessionView = chatAvailable ? sessionPick : "terminal";
  const browserOpen = browserAvailable && (linked ? linked === "browser" : browserPref);
  const view: TerminalViewMode = browserOpen ? "browser" : sessionView;
  /** `keepBrowser`: it is shown beside the session, so choosing how the
   *  session is shown leaves it open (R59). */
  const choose = (next: TerminalViewMode, keepBrowser = false) => {
    setLinked(null);
    if (next === "browser") {
      setBrowserPref(true);
      return;
    }
    setBrowserPref(keepBrowser);
    setPref(next);
  };
  return {
    view,
    /** The session's own view, under or beside the browser. */
    sessionView,
    chatAvailable,
    browserAvailable,
    setView: choose,
    closeBrowser: () => choose(sessionView),
  };
}
