import type { ProjectActivityEvent } from "@/db/queries/activity";

/** One-line summary for Control table / live tab rows. */
export function latestActivitySummary(activity: ProjectActivityEvent[]): string | null {
  return activity[0]?.title ?? null;
}
