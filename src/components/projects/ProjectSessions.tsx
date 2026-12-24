"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { useSessionIndex } from "@/components/terminal/use-session-index";
import { useMachineNames } from "@/hooks/use-machine-names";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { Section } from "@/components/ui/section-heading";
import { AI_TOOL_NAMES, projectSessionRows, type ProjectSessionRow } from "@/lib/project-sessions";
import { cn } from "@/lib/utils";

const DOT = {
  working: "ui-dot-positive",
  attention: "ui-dot-warning",
  bad: "ui-dot-negative",
  quiet: "ui-dot-neutral",
} as const;

/** Earlier sessions shown before "Show all": enough to find yesterday's. */
const EARLIER_SHOWN = 8;

/**
 * A project's sessions (redesign PRD 6.4): each with what it was for, its
 * true state, its AI tool, its model and the machine by its own name, and
 * when. A row opens the session in the Terminal. Read from the one session
 * index, so this tab, the Terminal and Machines say the same.
 */
export function ProjectSessions({
  projectKeys,
  buildHref,
}: {
  projectKeys: string[];
  /** The whole build on one screen (R55), when this person may open it. */
  buildHref?: string | null;
}) {
  const { sessions, loading } = useSessionIndex();
  const machineNames = useMachineNames();
  const timeZone = useSessionTimeZone();
  const [all, setAll] = useState(false);
  const rows = projectSessionRows({
    sessions,
    projectKeys,
    aiToolNames: AI_TOOL_NAMES,
    machineNames,
    timeZone,
  });
  const open = rows.filter((r) => r.live);
  const earlier = rows.filter((r) => !r.live);

  const build = buildHref ? (
    <Link href={buildHref} className="ui-btn-secondary min-h-11 self-start">
      See the whole build
    </Link>
  ) : null;

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-secondary" role="status">
        <Loader2 className="ui-spinner" aria-hidden="true" /> Looking for this project&apos;s
        sessions…
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="ui-psess-empty">
        <p className="text-base text-text-primary">No session has run for this project yet.</p>
        <p className="text-sm text-text-secondary">
          A session is one AI tool working on this project on one machine. Start one from the
          Terminal, or ask Loki.
        </p>
        <Link href="/terminal" className="ui-btn-secondary min-h-11 self-start">
          Open the Terminal
        </Link>
        {build}
      </div>
    );
  }
  return (
    <div className="ui-psess">
      {build}
      {open.length > 0 && (
        <Section title="Open now">
          <Rows rows={open} />
        </Section>
      )}
      {earlier.length > 0 && (
        <Section title="Earlier">
          <Rows rows={all ? earlier : earlier.slice(0, EARLIER_SHOWN)} />
          {!all && earlier.length > EARLIER_SHOWN && (
            <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setAll(true)}>
              Show all {earlier.length}
            </button>
          )}
        </Section>
      )}
    </div>
  );
}

function Rows({ rows }: { rows: ProjectSessionRow[] }) {
  return (
    <ul className="ui-psess-rows">
      {rows.map((row) => {
        const body = (
          <>
            <span className={cn("ui-dot", DOT[row.tone])} aria-hidden="true" />
            <span className="ui-psess-name">{row.name}</span>
            <span className="ui-psess-state">
              {row.state}
              {row.stopped ? <span className="ui-psess-stopped"> · {row.stopped}</span> : null}
            </span>
            <span className="ui-psess-where">{row.where}</span>
            <span className="ui-psess-when">{row.when}</span>
            {row.href ? (
              <ChevronRight className="h-4 w-4 text-text-tertiary" aria-hidden="true" />
            ) : (
              // Keeps the columns in line with the rows that open.
              <span className="ui-psess-chev h-4 w-4" aria-hidden="true" />
            )}
          </>
        );
        return (
          <li key={row.id}>
            {row.href ? (
              <Link
                href={row.href}
                className="ui-psess-row"
                aria-label={`${row.name}: ${row.state}. Open in the Terminal`}
              >
                {body}
              </Link>
            ) : (
              <div className="ui-psess-row">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
