"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { FolderKanban, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { List, ListSearch } from "@/components/ui/list-row";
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
} from "@/lib/projects-page-stats";
import {
  isArchivedProject,
  isEarlierCopy,
  projectListLine,
  projectListTrailing,
  type ProjectRunNow,
} from "@/lib/project-list-line";
import { folderSiteWords } from "@/lib/previews/standing";
import type { WorkingSession } from "@/lib/project-working-session";
import type { ProjectGridRow } from "./project-grid-row";
import { ProjectRow } from "./ProjectRow";
import { ProjectsPane, type ProjectGoalLine } from "./ProjectsPane";
import { ProjectsTable } from "./ProjectsTable";
import { ListDetail } from "@/components/ui/list-detail";
import { useMediaQuery } from "@/hooks/use-media-query";

const FILTER_PARAMS = new Set<ProjectsPageFilter>([
  "working",
  "attention",
  "live",
  "client-sites",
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
  count: (s: ProjectsPageStats & { clientSites: number }) => number;
}[] = [
  // The sheet's four, in its order and its words (projects-phone-r3): All,
  // Working, Needs you, Live. Then the two this list already had.
  { id: null, label: "All", count: (s) => s.total },
  { id: "working", label: "Working", count: (s) => s.working },
  { id: "attention", label: "Needs you", count: (s) => s.attention },
  { id: "live", label: "Live", count: (s) => s.live },
  { id: "client-sites", label: "Client sites", count: (s) => s.clientSites },
  { id: "next-step", label: "With a next step", count: (s) => s.withNextStep },
  { id: "team", label: "Shared with you", count: (s) => s.team },
  // From Missions, which is folded into this list.
  { id: "needs-plan", label: "Needs a plan", count: (s) => s.needsPlan },
  { id: "reported-done", label: "Reported done", count: (s) => s.reportedDone },
];
const ALL = "all";
/** The pane was closed on purpose; null means nothing was chosen yet. */
const CLOSED = "closed";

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
  placeByProject = {},
  planByProject = {},
  goalsByProject = {},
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
  /** Its place in line, for a project that waits to start. */
  placeByProject?: Record<string, string>;
  /** entity id → where the project is against its goals (Missions' two lenses). */
  planByProject?: Record<string, ProjectPlanState>;
  /** entity id → its first goals, open ones first, for the pane. */
  goalsByProject?: Record<string, ProjectGoalLine[]>;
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
  const table = useMediaQuery("(min-width: 80rem)");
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
  // The closed ones fold under Archived, and this lens still shows them: it is
  // where someone looks for every site they made for somebody.
  const clientSites = useMemo(() => projects.filter((p) => p.folderSite), [projects]);
  const stats = useMemo(
    () => ({ ...computeProjectsPageStats(current, rowFacts), clientSites: clientSites.length }),
    [current, rowFacts, clientSites],
  );
  const lenses = SHOW.filter((l) => l.id === null || l.count(stats) > 0);

  const filtered = useMemo(
    () =>
      filterProjects(
        pageFilter === "client-sites" ? clientSites : current,
        debouncedQuery,
        pageFilter,
        lastDispatchByProject,
        sort,
        rowFacts,
      ),
    [clientSites, current, debouncedQuery, pageFilter, lastDispatchByProject, sort, rowFacts],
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
      place={placeByProject[p.id] ?? null}
      nowMs={nowMs}
      secondary={secondary}
    />
  );
  // A computer opens the first project beside the list, so the pane says
  // something true from the start; a phone goes to the project's own page.
  const picked =
    projects.find((p) => p.id === pickedId) ??
    (table && pickedId === null ? visible[0] : undefined);
  const close = () => setPickedId(CLOSED);

  const filters = (
    <div className="ui-projects-menus">
      {lenses.length > 1 ? (
        <>
          <div className="ui-projects-pills" role="group" aria-label="Which projects to show">
            {lenses.map((l) => (
              <button
                key={l.id ?? ALL}
                type="button"
                aria-pressed={pageFilter === l.id}
                className="ui-dlist-filter"
                onClick={() => {
                  setPageFilter(l.id);
                  setPickedId(null);
                  setListExpanded(false);
                }}
              >
                {l.label} {l.count(stats)}
              </button>
            ))}
          </div>
          <div className="xl:hidden">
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
          </div>
        </>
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
  );

  const list = (
    <div className="space-y-6">
      <section aria-label="Projects">
        <div className="ui-projects-top">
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
          {/* Fit or menu (rule 7): two one-button menus on one line on a phone;
              a wide screen has the room to show every lens. */}
          {filters}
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
        ) : table ? (
          <ProjectsTable
            projects={visible}
            pickedId={picked?.id ?? null}
            onPick={setPickedId}
            facts={{
              lastDispatchByProject,
              newNotesByProject,
              runNowByProject,
              workingByProject,
              placeByProject,
            }}
            nowMs={nowMs}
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
              Archived <span className="ui-projects-archived-count">{archivedShown.length}</span>
            </span>
          </summary>
          <List aria-label="Archived projects">
            {archivedShown.map((p) =>
              row(
                p,
                p.folderSite?.standing === "no"
                  ? folderSiteWords("no")
                  : isEarlierCopy(p.name)
                    ? "An earlier copy"
                    : "Archived",
              ),
            )}
          </List>
        </details>
      )}
    </div>
  );

  if (!table) return list;
  return (
    <ListDetail
      className="ui-projects-split"
      detailOpen={Boolean(picked)}
      onBack={close}
      list={list}
      detail={
        picked ? (
          <ProjectsPane
            project={picked}
            line={projectListLine(picked, {
              lastRunAt: lastDispatchByProject[picked.id] ?? null,
              newNotes: newNotesByProject[picked.id] ?? 0,
              runNow: runNowByProject[picked.id] ?? null,
              working: workingByProject[picked.id] ?? null,
              place: placeByProject[picked.id] ?? null,
            })}
            updated={projectListTrailing(lastDispatchByProject[picked.id], nowMs)}
            working={workingByProject[picked.id] ?? null}
            goals={goalsByProject[picked.id] ?? []}
            onClose={close}
          />
        ) : null
      }
    />
  );
}
