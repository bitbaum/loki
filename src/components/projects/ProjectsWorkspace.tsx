"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { FolderKanban, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { List, ListRow, ListSearch } from "@/components/ui/list-row";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { SEARCH_DEBOUNCE_MS } from "@/lib/constants/timings";
import { PROJECTS_LIST_CHUNK } from "@/lib/projects-display";
import {
  computeProjectsPageStats,
  filterProjects,
  projectRowWantsYou,
  isProjectsSort,
  PROJECTS_SORTS,
  type ProjectPlanState,
  type ProjectsPageFilter,
  type ProjectsPageStats,
  type ProjectsSort,
  type ProjectRowFacts,
} from "@/lib/projects-page-stats";
import {
  isArchivedProject,
  isEarlierCopy,
  projectListLine,
  type ProjectRunNow,
} from "@/lib/project-list-line";
import type { WorkingSession } from "@/lib/project-working-session";
import type { ProjectGridRow } from "./project-grid-row";
import { ProjectRow } from "./ProjectRow";
import { ListDetail } from "@/components/ui/list-detail";
import { useMediaQuery } from "@/hooks/use-media-query";
import Link from "next/link";
import { projectTitle } from "@/lib/project-display";
import { shortTimeAgo } from "@/lib/dates";

const FILTER_PARAMS = new Set<ProjectsPageFilter>([
  "working",
  "attention",
  "live",
  "next-step",
  "team",
  "needs-plan",
  "reported-done",
]);

function parseFilter(raw: string | null): ProjectsPageFilter {
  if (raw && FILTER_PARAMS.has(raw as ProjectsPageFilter)) return raw as ProjectsPageFilter;
  return null;
}

/** "Show: …" — each lens with its count, offered only when it holds something. */
const SHOW: {
  id: ProjectsPageFilter;
  label: string;
  count: (s: ProjectsPageStats) => number;
}[] = [
  // The sheet's four, in its order and its words (projects-phone-r3): All,
  // Working, Needs you, Live. Then the two this list already had.
  { id: null, label: "All", count: (s) => s.total },
  { id: "working", label: "Working", count: (s) => s.working },
  { id: "attention", label: "Needs you", count: (s) => s.attention },
  { id: "live", label: "Live", count: (s) => s.live },
  { id: "next-step", label: "With a next step", count: (s) => s.withNextStep },
  { id: "team", label: "Shared with you", count: (s) => s.team },
  // From Missions, which is folded into this list.
  { id: "needs-plan", label: "Needs a plan", count: (s) => s.needsPlan },
  { id: "reported-done", label: "Reported done", count: (s) => s.reportedDone },
];
const ALL = "all";

/** A search is a row worth having once the list is longer than a screen. */
const SEARCH_FROM = 8;

/**
 * The list of projects — a search, two menus that fit on one line, and rows
 * (design reset rules 3, 6 and 7). Nothing here sticks: the search is the
 * list's first row and scrolls away with it. Superseded copies and archived
 * projects fold under "Archived" at the end, kept and still openable.
 */
export function ProjectsWorkspace({
  projects,
  lastDispatchByProject = {},
  newNotesByProject = {},
  runNowByProject = {},
  workingByProject = {},
  planByProject = {},
  emptyAction,
}: {
  projects: ProjectGridRow[];
  /** entity id → ISO timestamp of the newest agent run. */
  lastDispatchByProject?: Record<string, string>;
  /** entity id → notes from the site nobody has looked at yet. */
  newNotesByProject?: Record<string, number>;
  /** entity id → what is running there now (absent = nothing). */
  runNowByProject?: Record<string, ProjectRunNow>;
  /** Who is building a project that is building now (its AI tool and machine). */
  workingByProject?: Record<string, WorkingSession>;
  /** entity id → where the project is against its goals (Missions' two lenses). */
  planByProject?: Record<string, ProjectPlanState>;
  /** The button an empty list offers — the same choice as the page's `+`. */
  emptyAction?: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [pageFilter, setPageFilter] = useState<ProjectsPageFilter>(() =>
    parseFilter(searchParams.get("filter")),
  );
  const [sort, setSort] = useState<ProjectsSort>(() => {
    const raw = searchParams.get("sort");
    return isProjectsSort(raw) ? raw : "priority";
  });
  const [listExpanded, setListExpanded] = useState(false);
  // One clock for every row's "2h", read once per render of the list.
  const [nowMs] = useState(() => Date.now());
  const wide = useMediaQuery("(min-width: 768px)");
  const [pickedId, setPickedId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
    if (pageFilter) params.set("filter", pageFilter);
    // Only when it differs from the default, so the common URL stays clean and
    // a shared link carries the order the sender was actually looking at.
    if (sort !== "priority") params.set("sort", sort);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }, [debouncedQuery, pageFilter, sort, pathname]);

  const [current, archived] = useMemo(() => {
    const keep: ProjectGridRow[] = [];
    const fold: ProjectGridRow[] = [];
    for (const p of projects) (isArchivedProject(p) ? fold : keep).push(p);
    return [keep, fold];
  }, [projects]);

  const rowFacts = useMemo(
    () => ({ newNotesByProject, runNowByProject, planByProject }),
    [newNotesByProject, runNowByProject, planByProject],
  );
  const stats = useMemo(() => computeProjectsPageStats(current, rowFacts), [current, rowFacts]);
  const lenses = SHOW.filter((l) => l.id === null || l.count(stats) > 0);

  const filtered = useMemo(
    () =>
      filterProjects(current, debouncedQuery, pageFilter, lastDispatchByProject, sort, rowFacts),
    [current, debouncedQuery, pageFilter, lastDispatchByProject, sort, rowFacts],
  );
  const archivedShown = useMemo(
    () => (pageFilter ? [] : filterProjects(archived, debouncedQuery, null, undefined, "az")),
    [archived, debouncedQuery, pageFilter],
  );

  // Never fold a flagged project below the chunk line — attention outranks
  // the fold. (Sorting already puts them first, so this only matters when
  // there are more flagged rows than the chunk size.)
  const flaggedCount = useMemo(
    () => filtered.filter((p) => projectRowWantsYou(p, rowFacts)).length,
    [filtered, rowFacts],
  );
  const chunk = Math.max(PROJECTS_LIST_CHUNK, flaggedCount);
  const listOverflow = filtered.length > chunk;
  const visible = listExpanded ? filtered : filtered.slice(0, chunk);

  const clear = () => {
    setQuery("");
    setPageFilter(null);
    setListExpanded(false);
  };

  if (projects.length === 0) {
    return <EmptyState icon={FolderKanban} title="No projects yet" action={emptyAction} />;
  }

  const row = (p: ProjectGridRow, secondary?: string) => (
    <ProjectRow
      key={p.id}
      project={p}
      lastDispatchAt={lastDispatchByProject[p.id] ?? null}
      newNotes={newNotesByProject[p.id] ?? 0}
      runNow={runNowByProject[p.id] ?? null}
      working={workingByProject[p.id] ?? null}
      nowMs={nowMs}
      secondary={secondary}
      onSelect={wide ? () => setPickedId(p.id) : undefined}
    />
  );
  const picked = projects.find((p) => p.id === pickedId) ?? null;

  return (
    <ListDetail
      detailOpen={Boolean(picked) && wide}
      onBack={() => setPickedId(null)}
      backLabel="Projects"
      emptyDetail={
        <ProjectsOverview
          stats={stats}
          projects={current}
          lastDispatchByProject={lastDispatchByProject}
          facts={rowFacts}
          nowMs={nowMs}
          onPick={setPickedId}
        />
      }
      list={
        <div className="space-y-6">
          <section aria-label="Projects">
            {projects.length >= SEARCH_FROM && (
              <ListSearch
                value={query}
                onChange={(v) => {
                  setQuery(v);
                  setListExpanded(false);
                }}
                placeholder="Search projects"
              />
            )}

            {/* Fit or menu (rule 7): two one-button menus on one line, never a
            row of chips cut at the screen's edge. */}
            <div className="ui-projects-menus">
              {lenses.length > 1 ? (
                <ChoiceMenu
                  label="Show"
                  align="start"
                  value={pageFilter ?? ALL}
                  options={lenses.map((l) => ({
                    value: l.id ?? ALL,
                    label: `${l.label} (${l.count(stats)})`,
                  }))}
                  onChange={(v) => {
                    setPageFilter(v === ALL ? null : parseFilter(v));
                    setListExpanded(false);
                  }}
                />
              ) : (
                <span className="ui-projects-count">
                  {current.length} {current.length === 1 ? "project" : "projects"}
                </span>
              )}
              <ChoiceMenu
                label="Sort"
                value={sort}
                options={PROJECTS_SORTS.map(({ id, label, hint }) => ({
                  value: id,
                  label,
                  hint,
                }))}
                onChange={(id) => {
                  if (!isProjectsSort(id)) return;
                  setSort(id);
                  setListExpanded(false);
                }}
              />
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={SearchX}
                title={debouncedQuery ? `Nothing matches “${debouncedQuery}”` : "No projects here"}
                action={
                  <button type="button" onClick={clear} className="ui-btn-secondary min-h-11">
                    Show all projects
                  </button>
                }
              />
            ) : (
              <List aria-label="Projects">{visible.map((p) => row(p))}</List>
            )}
            {listOverflow && !listExpanded && (
              <button
                type="button"
                onClick={() => setListExpanded(true)}
                className="ui-projects-show-more"
              >
                Show all {filtered.length}
              </button>
            )}
          </section>

          {archivedShown.length > 0 && (
            <details className="ui-projects-archived" open={Boolean(debouncedQuery.trim())}>
              <summary className="ui-projects-archived-summary">
                <span className="ui-section-heading">
                  Archived{" "}
                  <span className="ui-projects-archived-count">{archivedShown.length}</span>
                </span>
              </summary>
              <List aria-label="Archived projects">
                {archivedShown.map((p) =>
                  row(p, isEarlierCopy(p.name) ? "An earlier copy" : "Archived"),
                )}
              </List>
            </details>
          )}
        </div>
      }
      detail={
        picked ? (
          <div className="space-y-3">
            <h2 className="ui-section-heading">{projectTitle(picked)}</h2>
            <p className="text-sm text-text-secondary">
              {
                projectListLine(picked, {
                  lastRunAt: lastDispatchByProject[picked.id] ?? null,
                  newNotes: newNotesByProject[picked.id] ?? 0,
                  runNow: runNowByProject[picked.id] ?? null,
                  working: workingByProject[picked.id] ?? null,
                }).text
              }
            </p>
            <Link href={`/projects/${picked.id}`} className="ui-btn-primary inline-flex min-h-11">
              Open project
            </Link>
          </div>
        ) : null
      }
    />
  );
}

/** Desktop: the right side of Projects when no project is picked. */
function ProjectsOverview({
  stats,
  projects,
  lastDispatchByProject,
  facts,
  nowMs,
  onPick,
}: {
  stats: ProjectsPageStats;
  projects: ProjectGridRow[];
  lastDispatchByProject: Record<string, string>;
  facts: ProjectRowFacts;
  nowMs: number;
  onPick: (id: string) => void;
}) {
  const attention = projects.filter((p) => projectRowWantsYou(p, facts)).slice(0, 5);
  const recent = [...projects]
    .filter((p) => lastDispatchByProject[p.id])
    .sort(
      (a, b) =>
        Date.parse(lastDispatchByProject[b.id] ?? "") -
        Date.parse(lastDispatchByProject[a.id] ?? ""),
    )
    .slice(0, 5);
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <div className="ui-projects-overview space-y-6" data-testid="projects-overview">
      <div>
        <h2 className="ui-section-heading">Your projects</h2>
        <p className="text-sm text-text-secondary">
          {count(stats.total, "project", "projects")}
          {stats.working > 0 ? ` · ${count(stats.working, "working", "working")}` : ""}
          {stats.attention > 0
            ? ` · ${count(stats.attention, "project needs you", "projects need you")}`
            : ""}
          {stats.live > 0 ? ` · ${count(stats.live, "live", "live")}` : ""}
        </p>
      </div>
      {attention.length > 0 && (
        <section aria-label="Needs you">
          <h3 className="ui-micro-label">Needs you</h3>
          <List aria-label="Projects that need you">
            {attention.map((p) => {
              const line = projectListLine(p, {
                lastRunAt: lastDispatchByProject[p.id] ?? null,
                newNotes: facts.newNotesByProject?.[p.id] ?? 0,
                runNow: facts.runNowByProject?.[p.id] ?? null,
              });
              return (
                <ListRow
                  key={p.id}
                  title={projectTitle(p)}
                  secondary={line.text}
                  status={line.tone ?? undefined}
                  onClick={() => onPick(p.id)}
                />
              );
            })}
          </List>
        </section>
      )}
      {recent.length > 0 && (
        <section aria-label="Recent activity">
          <h3 className="ui-micro-label">Recent activity</h3>
          <List aria-label="Recent project activity">
            {recent.map((p) => (
              <ListRow
                key={p.id}
                title={projectTitle(p)}
                trailing={shortTimeAgo(nowMs - Date.parse(lastDispatchByProject[p.id]!))}
                onClick={() => onPick(p.id)}
              />
            ))}
          </List>
        </section>
      )}
      <p className="text-sm text-text-tertiary">Pick a project to see how it is.</p>
    </div>
  );
}
