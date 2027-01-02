"use client";

import { useEffect, useState } from "react";
import { nothingOpenProject } from "@/lib/terminal-project-selection";
import { EMPTY_DRAFT, type LaunchDraft } from "./launch-draft";

/**
 * The New session dialog: whether it is open, and the draft it shares with the
 * page's own box. `box` is that box's project, null while a session is on
 * screen; the dialog then opens on the session's project, on a fresh draft.
 */
export function useNewSession(
  input: Omit<Parameters<typeof nothingOpenProject>[0], "draft"> & {
    activeTab: string | null;
    initialOpen: boolean;
  },
) {
  const [open, setOpen] = useState(input.initialOpen);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  return {
    open,
    draft,
    onDraft: (change: Partial<LaunchDraft>) => setDraft((was) => ({ ...was, ...change })),
    box: input.activeTab ? null : nothingOpenProject({ ...input, draft }),
    show: () => setOpen(true),
    close: () => {
      setOpen(false);
      if (input.activeTab) setDraft(EMPTY_DRAFT);
    },
  };
}

/** Ctrl or Cmd + Shift + N, from anywhere on the page. */
export function useNewSessionShortcut(enabled: boolean, onOpen: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      if (event.key.toLowerCase() !== "n" || !enabled) return;
      event.preventDefault();
      onOpen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, onOpen]);
}
