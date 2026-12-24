import Link from "next/link";
import { projectListLine, projectListTrailing, type ProjectRunNow } from "@/lib/project-list-line";
import { projectTitle } from "@/lib/project-display";
import type { WorkingSession } from "@/lib/project-working-session";
import type { ProjectGridRow } from "./project-grid-row";

/**
 * The projects on a computer (sheet `projects-desktop-r2`): name, how it is,
 * who works on it now, when it last moved. A click opens the project in the
 * pane beside; a second click, or a click with a modifier, opens its page.
 */
export function ProjectsTable({
  projects,
  pickedId,
  onPick,
  facts,
  nowMs,
}: {
  projects: ProjectGridRow[];
  pickedId: string | null;
  onPick: (id: string) => void;
  facts: {
    lastDispatchByProject: Record<string, string>;
    newNotesByProject: Record<string, number>;
    runNowByProject: Record<string, ProjectRunNow>;
    workingByProject: Record<string, WorkingSession>;
    placeByProject: Record<string, string>;
  };
  nowMs: number;
}) {
  return (
    <div className="ui-ptable">
      <div className="ui-ptable-head" aria-hidden="true">
        <span>Project</span>
        <span>State</span>
        <span>Working on it</span>
        <span>Updated</span>
      </div>
      <ul aria-label="Projects">
        {projects.map((p) => {
          const working = facts.workingByProject[p.id] ?? null;
          const line = projectListLine(p, {
            lastRunAt: facts.lastDispatchByProject[p.id] ?? null,
            newNotes: facts.newNotesByProject[p.id] ?? 0,
            runNow: facts.runNowByProject[p.id] ?? null,
            place: facts.placeByProject[p.id] ?? null,
          });
          const who = [working?.aiTool, working?.machine].filter(Boolean).join(" · ");
          const picked = p.id === pickedId;
          return (
            <li key={p.id}>
              <Link
                href={`/projects/${p.id}`}
                className="ui-ptable-row"
                data-selected={picked || undefined}
                aria-current={picked ? "true" : undefined}
                onClick={(e) => {
                  if (picked || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  onPick(p.id);
                }}
              >
                <span className="ui-ptable-name">{projectTitle(p)}</span>
                <span className="ui-ptable-state">
                  <span className={`ui-dot ui-dot-${line.tone ?? "neutral"}`} aria-hidden="true" />
                  <span className="truncate">
                    {p.readonly ? `Shared with you · ${line.text}` : line.text}
                  </span>
                </span>
                <span className="ui-ptable-who">{who}</span>
                <span className="ui-ptable-when">
                  {projectListTrailing(facts.lastDispatchByProject[p.id], nowMs) ?? "Never"}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
