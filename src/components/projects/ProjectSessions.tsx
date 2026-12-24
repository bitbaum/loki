"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, SquareTerminal } from "lucide-react";
import { useSessionIndex } from "@/components/terminal/use-session-index";
import { useMachineNames } from "@/hooks/use-machine-names";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { EmptyState } from "@/components/ui/empty-state";
import { Fold } from "@/components/ui/fold";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import {
  AI_TOOL_NAMES,
  foldRepeats,
  projectSessionRows,
  type ProjectSessionRow,
} from "@/lib/project-sessions";

const DOT = {
  working: "positive",
  attention: "warning",
  bad: "negative",
  quiet: "neutral",
} as const;

/** Earlier sessions shown before "Show all": enough to find yesterday's. */
const EARLIER_SHOWN = 8;

/**
 * A project's sessions (redesign PRD 6.4): each with what it was for, its
 * true state, its AI tool, its model and the machine by its own name, and
 * when. A row opens the session in the Terminal. Read from the one session
 * index, so this tab, the Terminal and Machines say the same. The ones that
 * did not finish are folded away, each with why: they were a long list that
 * said "Failed" on every line.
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
  const earlier = foldRepeats(rows.filter((r) => !r.live && r.tone !== "bad"));
  const unfinished = foldRepeats(rows.filter((r) => !r.live && r.tone === "bad"));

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
      <EmptyState
        icon={SquareTerminal}
        title="No session has run for this project yet"
        action={
          <Link href="/terminal" className="ui-btn-secondary min-h-11">
            Open the Terminal
          </Link>
        }
      />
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
      {unfinished.length > 0 && (
        <Fold title="Did not finish" note={String(unfinished.reduce((n, row) => n + row.times, 0))}>
          <Rows rows={unfinished} />
        </Fold>
      )}
    </div>
  );
}

function Rows({ rows }: { rows: ProjectSessionRow[] }) {
  return (
    <List>
      {rows.map((row) => (
        <ListRow
          key={row.id}
          className="ui-psess-row"
          href={row.href ?? undefined}
          label={`${row.name}: ${row.state}. Open in the Terminal`}
          title={row.name}
          status={DOT[row.tone]}
          secondary={
            <>
              {[row.state, row.why, row.times > 1 ? `${row.times} times` : null]
                .filter(Boolean)
                .join(" · ")}
              <span className="ui-psess-where">{row.where}</span>
            </>
          }
          trailing={row.when}
          chevron={Boolean(row.href)}
        />
      ))}
    </List>
  );
}
