"use client";

import { useRouter } from "next/navigation";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import type { DigestWindow } from "@/db/queries/digests";
import type { ActivityFilter, ActivityWhere } from "@/lib/activity-events";
import { WINDOW_CHOICE_LABEL, activityHref } from "./activity-shared";

const ALL = "__all__";

/**
 * What the page covers — when, and which project — as two menus on one line
 * (design reset rule 7). They were a strip of project chips cut off at the
 * right edge and a time picker in a card of its own.
 */
export function ActivityScope({
  window,
  project,
  filter,
  where,
  projects,
}: {
  window: DigestWindow;
  project: string | null;
  filter: ActivityFilter;
  where?: ActivityWhere;
  projects: { key: string; title: string }[];
}) {
  const router = useRouter();
  const go = (next: { window?: DigestWindow; project?: string | null }) =>
    router.push(
      activityHref({
        window: next.window ?? window,
        project: next.project === undefined ? project : next.project,
        filter,
        ...where,
      }),
    );
  return (
    <div className="flex flex-wrap items-center gap-x-6">
      <ChoiceMenu
        label="When"
        value={window}
        align="start"
        options={(Object.keys(WINDOW_CHOICE_LABEL) as DigestWindow[]).map((w) => ({
          value: w,
          label: WINDOW_CHOICE_LABEL[w],
        }))}
        onChange={(w) => go({ window: w })}
      />
      {projects.length > 1 && (
        <ChoiceMenu
          label="Project"
          value={project ?? ALL}
          align="start"
          options={[
            { value: ALL, label: "All projects" },
            ...projects
              .slice()
              .sort((a, b) => a.title.localeCompare(b.title))
              .map((p) => ({ value: p.key, label: p.title })),
          ]}
          onChange={(key) => go({ project: key === ALL ? null : key })}
        />
      )}
    </div>
  );
}

/** "Show: Needs you (2) ▾" — the feed's outcome filter, at its heading. The
 *  counts were a second row of chips that scrolled off the right edge. */
export function ActivityShowMenu({
  window,
  project,
  filter,
  where,
  options,
}: {
  window: DigestWindow;
  project: string | null;
  filter: ActivityFilter;
  where?: ActivityWhere;
  options: { value: ActivityFilter; label: string }[];
}) {
  const router = useRouter();
  return (
    <ChoiceMenu
      label="Show"
      value={filter}
      options={options}
      onChange={(f) => router.push(activityHref({ window, project, filter: f, ...where }))}
    />
  );
}

type WhereChoice = { value: string; label: string; count: number };

/**
 * "AI tool: Claude Code (3) ▾" and "Machine: Loki Cloud (2) ▾" (redesign PRD
 * 6.6): the list narrowed to one AI tool, one machine, or both. A menu only
 * where there is a choice, or to leave one already made; nothing at all when
 * the window names one AI tool on one machine.
 */
export function ActivityWhereMenus({
  window,
  project,
  filter,
  where,
  tools,
  machines,
}: {
  window: DigestWindow;
  project: string | null;
  filter: ActivityFilter;
  where: ActivityWhere;
  tools: WhereChoice[];
  machines: WhereChoice[];
}) {
  const router = useRouter();
  const go = (next: Partial<ActivityWhere>) =>
    router.push(activityHref({ window, project, filter, ...where, ...next }));
  const withAll = (all: string, list: WhereChoice[]) => [
    { value: ALL, label: all },
    ...list.map((o) => ({ value: o.value, label: `${o.label} (${o.count})` })),
  ];
  const showTools = tools.length > 1 || Boolean(where.tool);
  const showMachines = machines.length > 1 || Boolean(where.machine);
  if (!showTools && !showMachines) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6">
      {showTools && (
        <ChoiceMenu
          label="AI tool"
          value={where.tool ?? ALL}
          align="start"
          options={withAll("All AI tools", tools)}
          onChange={(v) => go({ tool: v === ALL ? null : v })}
        />
      )}
      {showMachines && (
        <ChoiceMenu
          label="Machine"
          value={where.machine ?? ALL}
          align="start"
          options={withAll("All machines", machines)}
          onChange={(v) => go({ machine: v === ALL ? null : v })}
        />
      )}
    </div>
  );
}
