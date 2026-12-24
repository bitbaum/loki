/**
 * The Inbox line about what was left behind (PRD compute-continuity R941):
 * always one line for all projects, never one per thing. Pure.
 */
import { LEFT_AFTER_DAYS } from "./model";

/** Put away: not said again for this long, whatever else goes quiet. */
const QUIET_DAYS = 14;
const DAY_MS = 86_400_000;

export type LeftLine = { title: string; description: string; count: number };

export function leftLine(
  open: ReadonlyArray<{ project: string; title: string; days: number }>,
): LeftLine | null {
  const oldest = open[0];
  if (!oldest) return null;
  const projects = new Set(open.map((t) => t.project)).size;
  const things = open.length === 1 ? "1 thing" : `${open.length} things`;
  const where = projects === 1 ? `on ${oldest.project}` : `on ${projects} projects`;
  return {
    title: `Nobody has touched ${things} ${where} for ${LEFT_AFTER_DAYS} days or more`,
    description: `The oldest, on ${oldest.project}: “${oldest.title.slice(0, 120)}”, ${oldest.days} days. Continue it, park it or drop it.`,
    count: open.length,
  };
}

/** Is there a line to write today, given the ones of this type written before? */
export function mayRaiseLeft(
  before: ReadonlyArray<{ dismissedAt: Date | null }>,
  now: number,
): boolean {
  return !before.some((a) => a.dismissedAt && now - a.dismissedAt.getTime() < QUIET_DAYS * DAY_MS);
}
