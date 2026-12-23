"use client";

import type { SessionIndexRow } from "@/lib/session-index-load";
import { EarlierAction } from "./EarlierAction";

/** The starts that are not on a computer yet, in the order they were asked
 *  for. Null when nothing waits. */
export function waitingStarts(sessions: readonly SessionIndexRow[]): SessionIndexRow[] {
  return sessions
    .filter((s) => s.liveness === "waiting_start" && s.resuming)
    .sort((a, b) => Date.parse(a.startedAt ?? "") - Date.parse(b.startedAt ?? ""));
}

/** One waiting start: what it is, why it waits and how to take it back. */
export function WaitingStartRow({
  session: s,
  name,
  classes,
  onChanged,
}: {
  session: SessionIndexRow;
  name: string;
  classes: { row: string; title: string; meta: string; action: string };
  onChanged: () => void;
}) {
  return (
    <li className={classes.row}>
      <span className="ui-dot-neutral" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={classes.title}>{name}</span>
        <span className={classes.meta}>
          {[s.providerName, s.resuming?.line].filter(Boolean).join(" · ")}
        </span>
      </span>
      <EarlierAction
        session={s}
        busy={false}
        action="Cancel"
        name={name}
        className={classes.action}
        onResume={() => undefined}
        onChanged={onChanged}
      />
    </li>
  );
}
