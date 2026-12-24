"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sourceOfMachine } from "@/config/terminal-modes";
import { EarlierSessions } from "./EarlierSessions";
import { isTranscriptProvider } from "@/lib/transcript-providers";
import { OutsideSession } from "./OutsideSession";
import { SessionRow } from "./SessionRow";
import { openName } from "./session-names";
import type { OpenNames } from "./use-session-index";
import { WaitingStarts, waitingStarts } from "./WaitingStarts";

/**
 * Every session, on every machine, behind one chip: the ones open now, and
 * the ones that ended but can be picked up where they stopped. One action a
 * row: Open a live one, Resume an ended one.
 *
 * Until now the Terminal showed only the tabs a builder had open this minute.
 * A lane that finished overnight was gone from the page, and the way back to
 * its work was a new session that knew nothing about it (owner, 2026-12-05).
 */
export function TerminalSessionList({
  sessions,
  openNames = {},
  onOpen,
  onChanged,
}: {
  sessions: readonly SessionIndexRow[];
  /** What each open session is called, as on its tab and in the header. */
  openNames?: OpenNames;
  /** Show a live session's tab (and switch to its machine). */
  onOpen: (session: SessionIndexRow) => void;
  /** Something was resumed: read the list again. */
  onChanged: () => void;
}) {
  const timeZone = useSessionTimeZone();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState<SessionIndexRow | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const owned = sessions.filter((s) => s.tab);
  // Sessions on the person's machines that Loki did not start: the AI tools'
  // own lists and the hooks tell of them (PRD 6.5.1 points 4 and 5). They are
  // listed so this list matches the CLI's, and can be read here (R29).
  const outside = sessions.filter((s) => !s.tab && s.state !== "done" && s.state !== "failed");
  if (owned.length === 0 && outside.length === 0) return null;
  const live = owned.filter((s) => s.liveness === "live_pty");
  const waiting = waitingStarts(sessions).length;
  const asking = live.filter((s) => s.state === "waiting").length;

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="ui-chip-toggle gap-1.5"
        aria-expanded={open}
        aria-controls="terminal-session-list"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={asking ? "ui-dot-warning" : "ui-dot-neutral"} aria-hidden="true" />
        {asking
          ? `${asking} asking you`
          : live.length
            ? `${live.length} open`
            : waiting
              ? `${waiting} waiting to start`
              : "Sessions"}
        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <section
          id="terminal-session-list"
          aria-label="Sessions"
          className="ui-menu ui-term-sessions"
        >
          {live.length > 0 && (
            <>
              <h2 className="ui-term-sessions-head">Open now</h2>
              <ul>
                {live.map((s) => {
                  const where = sourceOfMachine(s.machine);
                  return (
                    <SessionRow
                      key={s.id}
                      session={s}
                      name={openName(s, where ? openNames[where] : undefined, timeZone)}
                      onOpen={() => {
                        onOpen(s);
                        setOpen(false);
                      }}
                    />
                  );
                })}
              </ul>
            </>
          )}
          <WaitingStarts sessions={sessions} onChanged={onChanged} />
          <EarlierSessions sessions={sessions} onResumed={onChanged} />
          {outside.length > 0 && (
            <details>
              <summary className="ui-term-sessions-head min-h-11 cursor-pointer content-center">
                Started outside Loki · {outside.length}
              </summary>
              <ul>
                {outside.map((s) => (
                  <SessionRow
                    key={s.id}
                    session={s}
                    onOpen={
                      isTranscriptProvider(s.provider)
                        ? () => {
                            setReading(s);
                            setOpen(false);
                          }
                        : undefined
                    }
                  />
                ))}
              </ul>
              <p className="px-3 pt-1 text-xs text-text-tertiary">
                Listed as their AI tool reports them. You can read them here. To type into one, use
                the terminal it was started in.
              </p>
            </details>
          )}
        </section>
      )}
      {reading && <OutsideSession session={reading} onClose={() => setReading(null)} />}
    </div>
  );
}
