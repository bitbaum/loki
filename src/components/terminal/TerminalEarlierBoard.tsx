"use client";

import { useState } from "react";
import type { SessionIndexRow } from "@/lib/session-index-load";
import {
  earlierNewestFirst,
  earlierSessionStatus,
  sessionPlaceLine,
} from "@/lib/session-list-display";
import { EarlierAction } from "./EarlierAction";
import { CarryOnButton, offersAnotherTool } from "./CarryOnSheet";
import { resumeSession, sessionFullTitle, sessionLine } from "./TerminalSessionList";
import { SessionTitleTip } from "./SessionTitleTip";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";

/**
 * Earlier on a wide screen, in the main pane: titles fit on one line, each
 * row has its folder, its time and Resume. The phone keeps the session list.
 */
export function TerminalEarlierBoard({
  sessions,
  onResumed,
}: {
  sessions: readonly SessionIndexRow[];
  onResumed: () => void;
}) {
  const earlier = earlierNewestFirst(
    sessions.filter((s) => Boolean(s.tab) && s.liveness === "ended_resumable"),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const timeZone = useSessionTimeZone();
  if (earlier.length === 0) return null;

  async function resume(s: SessionIndexRow) {
    setBusy(s.id);
    const r = await resumeSession(s);
    setNote(r.note);
    setBusy(null);
    if (r.ok) onResumed();
  }

  return (
    <section className="ui-term-earlier-board" aria-label="Earlier sessions">
      <h2 className="ui-term-sidebar-head">Earlier</h2>
      <ul>
        {earlier.map((s) => {
          const status = earlierSessionStatus(s, undefined, timeZone);
          const short = sessionLine(s, timeZone);
          const full = sessionFullTitle(s, timeZone);
          return (
            <li key={s.id} className="ui-term-earlier-board-row">
              <span className="min-w-0 flex-1">
                <SessionTitleTip
                  short={short}
                  full={full}
                  className="ui-term-earlier-board-title"
                  onOpen={() => setDetails(details === s.id ? null : s.id)}
                />
                <span className="ui-term-sidebar-meta">{sessionPlaceLine(s)}</span>
                <span className="ui-term-sidebar-meta-wrap">{status.reason}</span>
                {details === s.id ? (
                  <span className="ui-term-sidebar-meta-wrap">
                    {[full, sessionPlaceLine(s), status.reason, s.providerName ?? s.provider]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                ) : null}
                {(details === s.id || offersAnotherTool(s)) && s.tab ? (
                  <CarryOnButton tab={s.tab} name={short} onChanged={onResumed} />
                ) : null}
              </span>
              <EarlierAction
                session={s}
                busy={busy === s.id}
                action={status.action}
                name={short}
                className="ui-btn-secondary ui-term-sidebar-resume"
                onResume={() => void resume(s)}
                onChanged={onResumed}
              />
            </li>
          );
        })}
      </ul>
      {note && <p className="ui-term-sidebar-empty">{note}</p>}
    </section>
  );
}
