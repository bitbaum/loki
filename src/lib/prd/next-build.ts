/**
 * One plan item as a start: what the session is told and how its run is linked.
 * The hand-over and "Make it happen" both use it. The latter once built the
 * step somebody once typed by hand, however old (26 Dec 2026).
 */
import type { PrdBuildMark } from "@/db/schema/orchestration-runs";
import { prdBuildClosing } from "@/lib/project-dispatch-prompt";
import { itemBrief } from "./item-brief";
import type { PrdPageData } from "./page-data";
import { prdItemPrompt, prdItemSessionTitle } from "./start";

export type PlanBuild = { prompt: string; title: string; mark: PrdBuildMark; error?: never };

export const STILL_READING =
  "Loki is still reading what was built before, so it cannot say what comes next yet. Try again in a minute.";

/** The named item, else the plan's next one. null: nothing is ready to start. */
export function planBuildOf(
  data: PrdPageData,
  project: string,
  itemId: string | null = data.nextItemId,
): PlanBuild | null {
  const item = data.phases.flatMap((p) => p.items).find((i) => i.id === itemId);
  if (!item) return null;
  const prompt = prdItemPrompt({
    slug: data.slug,
    version: data.version,
    versionWhen: data.versionWhen,
    item,
    walkSet: data.walkSet ?? data.statusLists[0]?.set ?? null,
    keptPrivate: data.private,
    brief: itemBrief(item, data.private, data.slug),
  });
  return {
    prompt: `${prompt}\n\n${prdBuildClosing()}`,
    title: prdItemSessionTitle(item),
    mark: {
      slug: data.slug,
      tab: project,
      item: item.id,
      step: null,
      prdVersion: data.version,
    },
  };
}
