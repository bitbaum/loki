"use client";

import { useEffect, useState, type ReactNode } from "react";
import { isOldDraft, oldDraftWords } from "@/lib/old-draft";

/** The line over a box that holds an old draft, with its Clear. */
export function OldDraftNote({ words, onClear }: { words: string; onClear: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-1 text-xs text-text-secondary">
      <span role="status">{words}</span>
      <button type="button" className="ui-row-verb" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

/**
 * Watches the age of what stands in a box (R37). The caller says when words
 * were restored or edited; `hold()` is asked at every send and answers true
 * once for an old draft, so the first press only says how old it is. A page
 * left open overnight counts too, not only a draft read back from storage.
 */
export function useOldDraft(
  text: string,
  onClear: () => void,
): {
  note: ReactNode;
  restored: (writtenAt: number | null) => void;
  edited: () => void;
  reset: () => void;
  hold: () => boolean;
} {
  const [draft, setDraft] = useState<{ at: number | null; asked: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const waiting = draft !== null && Boolean(text.trim());
  useEffect(() => {
    if (!waiting) return;
    const look = () => setNow(Date.now());
    const timer = window.setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [waiting]);

  const old = waiting && isOldDraft(draft.at, now);
  return {
    note: old ? (
      <OldDraftNote words={oldDraftWords(draft.at, draft.asked)} onClear={onClear} />
    ) : null,
    restored: (at) => {
      setNow(Date.now());
      setDraft({ at, asked: false });
    },
    edited: () => setDraft({ at: Date.now(), asked: false }),
    reset: () => setDraft(null),
    hold: () => {
      if (!waiting || draft.asked || !isOldDraft(draft.at, Date.now())) return false;
      setNow(Date.now());
      setDraft({ ...draft, asked: true });
      return true;
    },
  };
}
