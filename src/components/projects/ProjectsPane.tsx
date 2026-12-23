import Link from "next/link";
import { ExternalLink, X } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import type { ProjectListLine } from "@/lib/project-list-line";
import { cleanDescription, plainWords, projectTitle } from "@/lib/project-display";
import type { WorkingSession } from "@/lib/project-working-session";
import type { ProjectGridRow } from "./project-grid-row";

export type ProjectGoalLine = { title: string; progress: number };

/** One project beside the list: how it is, who works on it, what it is for,
 *  its goals, and the way in (sheet `projects-desktop-r2`). */
export function ProjectsPane({
  project,
  line,
  updated,
  working,
  goals,
  onClose,
}: {
  project: ProjectGridRow;
  line: ProjectListLine;
  /** "2h", or null when no agent has worked on it. */
  updated: string | null;
  working: WorkingSession | null;
  goals: ProjectGoalLine[];
  onClose: () => void;
}) {
  const about = cleanDescription(project.description);
  const next = plainWords(project.attrs.next_step ?? "");
  const site = project.liveUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <aside className="ui-dpanel" aria-label={projectTitle(project)} data-testid="project-pane">
      <div className="ui-dpanel-head">
        <div className="min-w-0">
          <p className="ui-dpanel-kind">Project</p>
          <h2 className="ui-dpanel-title">{projectTitle(project)}</h2>
          <p className="ui-pane-state">
            <span className={`ui-dot ui-dot-${line.tone ?? "neutral"}`} aria-hidden="true" />
            {line.text}
            {updated ? ` · updated ${updated === "now" ? "just now" : `${updated} ago`}` : ""}
          </p>
        </div>
        <button
          type="button"
          className="ui-icon-btn min-h-11 min-w-11"
          aria-label="Close"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {about && (
        <div className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">What it is</h3>
          <p className="ui-dpanel-text line-clamp-5">{about}</p>
        </div>
      )}
      {(working || site) && (
        <List aria-label="Go to">
          {working && (
            <ListRow
              href={`/projects/${project.id}/watch`}
              status="positive"
              title="Watch the work"
              secondary={[working.aiTool, working.machine].filter(Boolean).join(" · ") || "Working"}
              chevron
            />
          )}
          {site && (
            <ListRow
              href={project.liveUrl!}
              external
              icon={ExternalLink}
              title="Open the site"
              secondary={site}
            />
          )}
        </List>
      )}
      {next && (
        <div className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">Next</h3>
          <p className="ui-dpanel-text line-clamp-4">{next}</p>
        </div>
      )}
      <div className="ui-dpanel-part">
        <h3 className="ui-dpanel-label">Goals</h3>
        {goals.length === 0 ? (
          <p className="text-sm text-text-secondary">No goals written yet.</p>
        ) : (
          <ul className="ui-pane-goals">
            {goals.map((g) => (
              <li key={g.title}>
                <span>{g.title}</span>
                <span className="ui-pane-goal-state">
                  {g.progress >= 100 ? "Done" : g.progress > 0 ? `${g.progress}%` : "Not started"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ui-dpanel-actions">
        <Link href={`/projects/${project.id}`} className="ui-dpanel-yes">
          Open project
        </Link>
      </div>
    </aside>
  );
}
