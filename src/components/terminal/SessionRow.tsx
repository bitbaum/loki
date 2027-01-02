"use client";

import { useState, type ReactNode } from "react";
import { Cloud, Laptop } from "lucide-react";
import { sourceOfMachine } from "@/config/terminal-modes";
import { useMachineNames } from "@/hooks/use-machine-names";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { machineNameFor } from "@/lib/machine-name";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sessionPlaceLine } from "@/lib/session-list-display";
import { isEndedRow, sessionRowWords } from "@/lib/session-row";
import { sessionStatusOf } from "@/lib/session-status";
import { cn } from "@/lib/utils";
import { CarryOnButton, offersAnotherTool } from "./CarryOnSheet";
import { EarlierAction } from "./EarlierAction";
import type { useResume } from "./resume-session";
import { sessionFullTitle, sessionLine } from "./session-names";
import { SessionTitleTip } from "./SessionTitleTip";
import { SESSION_STATUS_DOT } from "./session-status-dot";

/** Where a session runs, as a small mark with the machine's own name. */
export function MachineMark({ machine }: { machine: string }) {
  const names = useMachineNames();
  const where = sourceOfMachine(machine) === "machine" ? "machine" : "cloud";
  const Icon = where === "machine" ? Laptop : Cloud;
  return (
    <span className="ui-term-sidebar-where" title={machineNameFor(names, where)}>
      <Icon className="h-3.5 w-3.5" role="img" aria-label={machineNameFor(names, where)} />
    </span>
  );
}

function dotOf(s: SessionIndexRow): string {
  if (isEndedRow(s)) {
    return s.ended?.unexpected || s.stopped ? "ui-dot ui-dot-negative" : "ui-dot ui-dot-neutral";
  }
  return SESSION_STATUS_DOT[sessionStatusOf(s)];
}

/**
 * One session, drawn the same wherever sessions are listed (R103): its name,
 * then AI tool · model · effort · state · branch. The whole row of an open
 * session opens it; an ended one has Resume at its end.
 */
export function SessionRow({
  session: s,
  name,
  active = false,
  onOpen,
  resuming,
  onChanged,
}: {
  session: SessionIndexRow;
  /** The name its tab and header show; its own title otherwise. */
  name?: string;
  active?: boolean;
  /** Opens a live session. */
  onOpen?: () => void;
  /** The list's Resume (useResume), for an ended session. */
  resuming?: ReturnType<typeof useResume>;
  onChanged?: () => void;
}) {
  const timeZone = useSessionTimeZone();
  const [details, setDetails] = useState(false);
  const short = name ?? sessionLine(s, timeZone);
  const full = s.title ? sessionFullTitle(s, timeZone) : short;
  const { meta, note } = sessionRowWords(s, timeZone);
  const ended = isEndedRow(s);

  // Beside a button the reason had a third of a phone's width and ran to five
  // lines, so there it takes the row under both.
  const beside = ended && Boolean(resuming);
  const noteLine = note && (
    <span
      className={cn(
        "ui-term-sidebar-meta-wrap",
        beside && "ui-term-sidebar-under",
        !details && "line-clamp-2",
      )}
    >
      {note}
    </span>
  );

  const words = (title: ReactNode) => (
    <>
      <span className="ui-term-sidebar-mark" aria-hidden="true">
        <span className={dotOf(s)} />
      </span>
      <span className="min-w-0 flex-1">
        {title}
        {meta && <span className="ui-term-sidebar-meta-wrap">{meta}</span>}
        {!beside && noteLine}
        {details && full !== short && <span className="ui-term-sidebar-meta-wrap">{full}</span>}
        {details && ended && (
          <span className="ui-term-sidebar-meta-wrap break-words">{sessionPlaceLine(s)}</span>
        )}
        {ended && s.tab && (details || offersAnotherTool(s)) && (
          <CarryOnButton tab={s.tab} name={short} onChanged={onChanged} />
        )}
        {resuming?.answer?.id === s.id && (
          <span className="ui-term-sidebar-meta-wrap" role="status">
            {resuming.answer.note}
          </span>
        )}
      </span>
    </>
  );

  if (onOpen && !ended) {
    return (
      <li>
        <button
          type="button"
          className={cn("ui-term-sidebar-row min-h-11", active && "ui-term-sidebar-row-active")}
          aria-current={active ? "true" : undefined}
          onClick={onOpen}
        >
          {words(<SessionTitleTip short={short} full={full} className="ui-term-sidebar-title" />)}
          <MachineMark machine={s.machine} />
        </button>
      </li>
    );
  }
  return (
    <li className="ui-term-sidebar-earlier">
      {words(
        ended ? (
          <SessionTitleTip
            short={short}
            full={full}
            className="ui-term-sidebar-title"
            onOpen={() => setDetails((v) => !v)}
          />
        ) : (
          <span className="ui-term-sidebar-title">{short}</span>
        ),
      )}
      <span className="ui-term-sidebar-earlier-actions">
        <MachineMark machine={s.machine} />
        {ended && resuming && (
          <EarlierAction
            session={s}
            busy={resuming.busy === s.id}
            action="Resume"
            name={short}
            className="ui-btn-secondary ui-term-sidebar-resume"
            onResume={() => void resuming.resume(s)}
            onChanged={() => onChanged?.()}
          />
        )}
      </span>
      {beside && noteLine}
    </li>
  );
}
