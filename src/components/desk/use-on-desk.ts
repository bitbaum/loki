"use client";

import { useEffect } from "react";
import { showOnDesk } from "@/hooks/use-desk";
import type { TerminalSource, TerminalViewMode } from "@/config/terminal-modes";

/** Tell the other devices which session is on this screen. */
export function useOnDesk(
  tab: string | null,
  source: TerminalSource,
  view: TerminalViewMode,
  title: string | null,
): void {
  useEffect(() => {
    showOnDesk(
      tab && source !== "shell"
        ? { tab, source, view, title: title?.trim().slice(0, 200) || null }
        : null,
    );
  }, [tab, source, view, title]);
  useEffect(() => () => showOnDesk(null), []);
}
