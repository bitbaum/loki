import Link from "next/link";
import type { ProjectDossier } from "@/db/queries/project-dossier";
import type { DevLogEntry } from "@/db/schema/user-projects";
import { changeAnchor, projectChangelog } from "@/lib/project-changelog";
import { AI_TOOL_NAMES } from "@/lib/project-sessions";

/** A co-author line names an AI tool by one of these words. */
const TOOL_WORDS = [
  { word: /claude/i, name: AI_TOOL_NAMES.claude! },
  { word: /codex/i, name: AI_TOOL_NAMES.codex! },
  { word: /cursor/i, name: AI_TOOL_NAMES.cursor! },
  { word: /grok/i, name: AI_TOOL_NAMES.grok! },
];

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "Europe/Zurich",
});

/**
 * The project's changelog on its Overview (redesign PRD 9C.3): what was
 * built, when, and by which AI tool where that is recorded. Put together from
 * commits, Loki's successful runs and the sessions' reports; nobody types it.
 * A run's line opens the run.
 */
export function ProjectChangelog({
  dossier,
  runHref,
  planHref,
}: {
  dossier: ProjectDossier;
  runHref?: (runId: string) => string;
  /** The project's plan, for the items a change carries. */
  planHref?: string;
}) {
  const { entries, more } = projectChangelog({
    commits: dossier.commits,
    runs: dossier.runs.map((run) => ({
      id: run.id,
      adapter: run.adapter,
      outcome: run.outcome,
      finishedAt: run.finishedAt,
      done: run.summary?.done ?? null,
    })),
    reports: ((dossier.detail.devLog ?? []) as DevLogEntry[]).map((entry) => ({
      date: entry.date,
      done: entry.done,
    })),
    aiToolNames: AI_TOOL_NAMES,
    toolWords: TOOL_WORDS,
  });

  if (entries.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Nothing is recorded yet. Each change shows up here when it is saved or a session finishes
        it.
      </p>
    );
  }
  return (
    <>
      <ul className="ui-pchange">
        {entries.map((entry) => {
          const body = (
            <>
              <span className="ui-pchange-when">{DAY.format(new Date(entry.at))}</span>
              <span className="ui-pchange-text">
                {entry.text}
                {planHref && entry.items.length > 0 && (
                  <a href={planHref} className="ui-section-link ml-2">
                    {entry.items.join(", ")}
                  </a>
                )}
              </span>
              {entry.by && <span className="ui-pchange-by">{entry.by}</span>}
            </>
          );
          return (
            <li key={entry.key} id={entry.pr ? changeAnchor(entry.pr) : undefined}>
              {entry.runId && runHref ? (
                <Link
                  href={runHref(entry.runId)}
                  className="ui-pchange-row hover:bg-surface-raised"
                >
                  {body}
                </Link>
              ) : (
                <div className="ui-pchange-row">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <p className="mt-2 text-xs text-text-tertiary">
          {more} earlier {more === 1 ? "change" : "changes"} not shown. Everything that happened is
          on the Sessions tab.
        </p>
      )}
    </>
  );
}
