"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Terminal } from "@xterm/xterm";
import { OldDraftNote } from "@/components/composer/use-old-draft";
import { isOldDraft, oldDraftWords, unsentLine, type ScreenRow } from "@/lib/old-draft";
import type { TerminalTransport } from "./terminal-transport";

const ENTER = "\r";
/** Deletes to the start of the line, in Claude Code, Codex and a shell; at
 *  the start of a line it goes on with the line above. */
const DELETE_LINE = "\x15";
const CLEAR_PRESSES = 40;
/** The input line stands at the bottom, over a few lines of hints. */
const ROWS = 14;

const typedKey = (session: string) => `loki:typed:${session}`;

function lastTyped(session: string): number | null {
  try {
    const at = Number(window.localStorage.getItem(typedKey(session)));
    return at > 0 ? at : null;
  } catch {
    return null;
  }
}

function rememberTyped(session: string): void {
  try {
    window.localStorage.setItem(typedKey(session), String(Date.now()));
  } catch {
    /* storage unavailable: nothing is held back */
  }
}

function bottomRows(term: Terminal): ScreenRow[] {
  const buffer = term.buffer.active;
  const end = buffer.baseY + term.rows;
  const rows: ScreenRow[] = [];
  for (let y = Math.max(0, end - ROWS); y < end; y++) {
    const line = buffer.getLine(y);
    if (!line) continue;
    const text = line.translateToString(true);
    const at = text.search(/[›❯>]\s+\S/);
    const first = at < 0 ? -1 : at + 1 + text.slice(at + 1).search(/\S/);
    rows.push({ text, faint: first >= 0 && Boolean(line.getCell(first)?.isDim()) });
  }
  return rows;
}

/**
 * The AI tool's own input line can hold last night's words as well (R37). An
 * Enter as the first key after more than 12 hours is held once and says so;
 * the next Enter sends. Only for a session this person typed into here: when
 * the time is not known nothing is held.
 */
export function useOldLine(
  termRef: RefObject<Terminal | null>,
  transportRef: RefObject<TerminalTransport>,
): { holdRef: RefObject<(data: string) => boolean>; note: ReactNode } {
  const [held, setHeld] = useState<number | null>(null);
  const asked = useRef(false);

  const hold = (data: string): boolean => {
    const session = transportRef.current.key;
    const at = lastTyped(session);
    if (data === ENTER && !asked.current && at !== null && isOldDraft(at, Date.now())) {
      if (termRef.current && unsentLine(bottomRows(termRef.current))) {
        asked.current = true;
        setHeld(at);
        return true;
      }
    }
    asked.current = false;
    setHeld(null);
    rememberTyped(session);
    return false;
  };

  // The terminal is set up once and asks through this ref at every key.
  const holdRef = useRef(hold);
  useEffect(() => {
    holdRef.current = hold;
  });

  const clear = async () => {
    const transport = transportRef.current;
    asked.current = false;
    setHeld(null);
    for (let i = 0; i < CLEAR_PRESSES; i++) await transport.sendKey(DELETE_LINE);
  };

  return {
    holdRef,
    note:
      held === null ? null : (
        <div className="ui-term-oldest">
          <OldDraftNote
            words={oldDraftWords(held, true).replace("Press send", "Press Enter")}
            onClear={() => void clear().catch(() => {})}
          />
        </div>
      ),
  };
}
