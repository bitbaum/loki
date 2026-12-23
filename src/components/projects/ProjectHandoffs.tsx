import { ADAPTER_DEFINITIONS } from "@/lib/orchestration/adapters";
import type { SessionHandoffEntry } from "@/lib/session-handoff-log";
import { timeAgo } from "@/lib/dates";

function author(entry: SessionHandoffEntry): string {
  const tool = entry.agent
    ? ((ADAPTER_DEFINITIONS as Record<string, { label: string } | undefined>)[entry.agent]?.label ??
      entry.agent)
    : "Not recorded which AI tool";
  return entry.model ? `${tool} · ${entry.model}` : tool;
}

/**
 * What each session left for the next one, and who wrote it. An agent's words
 * to another agent, so it stays closed under the plan and is the owner's only:
 * the page's own "Next step" never quotes it (ProjectDossierSections).
 */
export function ProjectHandoffs({ entries }: { entries: SessionHandoffEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <details className="ui-card-shell mt-7 p-4">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
        What agents left for the next one ({entries.length})
      </summary>
      <ul className="ui-devlog mt-3">
        {entries.map((entry) => (
          <li key={`${entry.tab}-${entry.at}`} className="ui-devlog-row">
            <div className="min-w-0 flex-1 break-words">
              <p className="ui-devlog-next">{author(entry)}</p>
              {entry.done && <p className="ui-devlog-done whitespace-pre-wrap">{entry.done}</p>}
              {entry.next && (
                <p className="ui-devlog-next whitespace-pre-wrap">Next: {entry.next}</p>
              )}
            </div>
            <time className="ui-listrow-trail" dateTime={entry.at}>
              {timeAgo(Date.parse(entry.at))}
            </time>
          </li>
        ))}
      </ul>
    </details>
  );
}
