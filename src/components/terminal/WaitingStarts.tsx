"use client";

import type { SessionIndexRow } from "@/lib/session-index-load";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { EarlierAction } from "./EarlierAction";
import { sessionLine } from "./session-names";

/** The starts that are not on a computer yet, in the order they were asked
 *  for. Null when nothing waits. */
export function waitingStarts(sessions: readonly SessionIndexRow[]): SessionIndexRow[] {
  return sessions
    .filter((s) => s.liveness === "waiting_start" && s.resuming)
    .sort((a, b) => Date.parse(a.startedAt ?? "") - Date.parse(b.startedAt ?? ""));
}

/** The starts that wait, under their heading; nothing when none does. */
export function WaitingStarts({
  sessions,
  onChanged,
}: {
  sessions: readonly SessionIndexRow[];
  onChanged: () => void;
}) {
  const timeZone = useSessionTimeZone();
  const waiting = waitingStarts(sessions);
  if (waiting.length === 0) return null;
  return (
    <section className="ui-term-sidebar-group w-full">
      <h2 className="ui-term-sidebar-head">Waiting to start</h2>
      <ul>
        {waiting.map((s) => (
          <WaitingStartRow
            key={s.id}
            session={s}
            name={sessionLine(s, timeZone)}
            onChanged={onChanged}
          />
        ))}
      </ul>
    </section>
  );
}

/** One waiting start: what it is, why it waits and how to take it back. */
function WaitingStartRow({
  session: s,
  name,
  onChanged,
}: {
  session: SessionIndexRow;
  name: string;
  onChanged: () => void;
}) {
  return (
    <li className="ui-term-sidebar-earlier">
      <span className="ui-term-sidebar-mark" aria-hidden="true">
        <span className="ui-dot ui-dot-neutral" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="ui-term-sidebar-title">{name}</span>
        <span className="ui-term-sidebar-meta-wrap">
          {[s.providerName, s.resuming?.line].filter(Boolean).join(" · ")}
        </span>
      </span>
      <EarlierAction
        session={s}
        busy={false}
        action="Cancel"
        name={name}
        className="ui-btn-secondary ui-term-sidebar-resume"
        onResume={() => undefined}
        onChanged={onChanged}
      />
    </li>
  );
}
