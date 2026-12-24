/**
 * The bell (redesign PRD 6.2, sheets `u-bell-*`): "12 need you. The bell
 * counts everything in the Inbox." Its number is the Inbox's own, and its
 * panel opens on the first lines of the Inbox with a way to the rest.
 *
 * Before this the bell counted notifications (things that happened), so it
 * read 1 beside an Inbox reading 3 (seen in the running app, 11 Dec 2026).
 * What happened is still in the panel, under its own heading, uncounted.
 *
 * Pure: the words and the lines.
 */
import type { InboxGroupId, InboxList } from "./list";

const ONE: Record<InboxGroupId, string> = {
  approvals: "Approval",
  "visitor-reports": "Visitor report",
  "failed-runs": "Failed run",
  "suggested-fixes": "Suggested fix",
  "studio-requests": "Studio request",
  projects: "Project",
  alerts: "Alert",
  machines: "Compute",
};

/** Something is wrong now (red on the sheet); the rest wait for a yes or a read. */
const BROKEN: ReadonlySet<InboxGroupId> = new Set(["failed-runs", "machines"]);

export type BellLine = {
  id: string;
  /** "Botsmann · 6 runs ran out of time" */
  title: string;
  /** "Failed run · today" */
  secondary: string;
  href: string;
  tone: "negative" | "warning";
};

/** The panel's first lines: the Inbox's own order, the recent groups first. */
export function bellLines(
  inbox: Pick<InboxList, "recent" | "older">,
  limit = 5,
): { lines: BellLine[]; more: number } {
  const rows = [...inbox.recent.flatMap((g) => g.rows), ...inbox.older];
  const lines = rows.slice(0, limit).map((row) => ({
    id: row.id,
    title: `${row.who} · ${row.text.replace(/[.\s]+$/, "")}`,
    secondary: [ONE[row.group], row.age].filter(Boolean).join(" · "),
    href: row.href,
    tone: BROKEN.has(row.group) || row.urgent ? ("negative" as const) : ("warning" as const),
  }));
  return { lines, more: Math.max(0, rows.length - lines.length) };
}

/** The panel's title and the bell's spoken name. Null: the count is not known. */
export function bellTitle(count: number | null): string {
  if (count === null) return "Needs you";
  if (count === 0) return "Nothing needs you";
  return count === 1 ? "1 needs you" : `${count} need you`;
}

export const BELL_COUNTS = "The bell counts everything in the Inbox";
