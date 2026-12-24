"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { earlierForProject, earlierParts } from "@/lib/session-list-display";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { readableTabName } from "./terminal-tab-order";
import { useResume } from "./resume-session";
import { SessionRow } from "./SessionRow";

/** Whether "Earlier" is open, remembered in this browser. */
const OPEN_KEY = "loki:terminal-earlier-open";
const write = (open: boolean) => (open ? "1" : "0");
const read = (raw: string) => raw === "1";

/** How many rows it shows before "Show all". */
const FIRST = 8;

/**
 * The sessions that ended and can be resumed (R36): one list, used in the
 * sidebar, on the phone and where nothing is open. Closed until asked for;
 * what ended by surprise, or is being brought back, stays in view above it.
 */
export function EarlierSessions({
  sessions,
  project = null,
  startWithProject = false,
  onResumed,
}: {
  sessions: readonly SessionIndexRow[];
  /** The project in view: the list can be cut to it. */
  project?: string | null;
  startWithProject?: boolean;
  onResumed: () => void;
}) {
  const [open, setOpen] = useLocalStorageState<boolean>(OPEN_KEY, false, write, read);
  const [only, setOnly] = useState(startWithProject);
  const [all, setAll] = useState(false);
  const resuming = useResume(onResumed);

  const every = earlierForProject(sessions, null);
  const own = project ? earlierForProject(sessions, project) : every;
  const canCut = own.length > 0 && own.length < every.length;
  const { attention, rest } = earlierParts(only && canCut ? own : every);
  if (every.length === 0) return null;
  const listed = all ? rest : rest.slice(0, FIRST);
  const row = (s: SessionIndexRow) => (
    <SessionRow key={s.id} session={s} resuming={resuming} onChanged={onResumed} />
  );
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <section className="ui-term-sidebar-group w-full" aria-label="Earlier sessions">
      {attention.length > 0 && <ul>{attention.map(row)}</ul>}
      {rest.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="ui-term-sidebar-head min-h-11"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <Chevron className="h-3.5 w-3.5" aria-hidden="true" />
            Earlier · {rest.length}
          </button>
          {open && canCut && project && (
            <button
              type="button"
              className="ui-btn-ghost min-h-11"
              onClick={() => setOnly((v) => !v)}
            >
              {only ? "All projects" : `Only ${readableTabName(project)}`}
            </button>
          )}
        </div>
      )}
      {open && <ul>{listed.map(row)}</ul>}
      {open && listed.length < rest.length && (
        <button
          type="button"
          className="ui-btn-ghost min-h-11 self-start"
          onClick={() => setAll(true)}
        >
          Show all {rest.length}
        </button>
      )}
    </section>
  );
}
