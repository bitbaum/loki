/**
 * The PRD page's visual aids beside the rotorelief (redesign PRD 9A.1, item
 * R5.1). Each answers one named question, from the data the page already
 * holds. Pure: every function returns rows and a sentence that says the same
 * thing in words (the text equivalent).
 *
 *   machineMap      "Which machine runs which session?"
 *   buildTimeline   "What happened today?"
 *   dependencyView  "What is holding an item?"
 *
 * Nothing is drawn that the data does not say. A session whose machine was
 * not recorded is shown as exactly that. What an item waits on is read from
 * the item's own text in the PRD (the items it names that are not verified),
 * and the page says so: it is what the PRD names, not a graph anyone drew.
 */
import type { PrdPageItem } from "./page-data";
import type { PrdSessionReport } from "./sessions";
import { itemIdsIn } from "./sessions";

type Item = Pick<
  PrdPageItem,
  "id" | "title" | "status" | "session" | "pullRequest" | "body" | "stop"
>;

const DONE = new Set(["verified", "live"]);

/** The AI tools of the sessions on the page, for the filter. In first-seen order. */
export function aiToolsOnPage(items: readonly Item[]): string[] {
  const tools: string[] = [];
  for (const item of items) {
    const tool = item.session?.aiTool;
    if (tool && !tools.includes(tool)) tools.push(tool);
  }
  return tools;
}

export type MachineMapRow = {
  /** The machine's own name; null for sessions whose machine was not recorded. */
  machine: string | null;
  sessions: Array<{
    itemId: string;
    title: string;
    aiTool: string | null;
    state: "working" | "idle" | "held" | "ended";
  }>;
};

/** Sessions that are not over, by machine. Machines with a working session first. */
export function machineMap(items: readonly Item[]): { rows: MachineMapRow[]; text: string } {
  const byMachine = new Map<string | null, MachineMapRow>();
  for (const item of items) {
    const s = item.session;
    if (!s || s.state === "ended") continue;
    const row = byMachine.get(s.machine) ?? { machine: s.machine, sessions: [] };
    row.sessions.push({ itemId: item.id, title: item.title, aiTool: s.aiTool, state: s.state });
    byMachine.set(s.machine, row);
  }
  const working = (r: MachineMapRow) => r.sessions.filter((s) => s.state === "working").length;
  const rows = [...byMachine.values()].sort(
    (a, b) =>
      Number(a.machine === null) - Number(b.machine === null) ||
      working(b) - working(a) ||
      (a.machine ?? "").localeCompare(b.machine ?? ""),
  );
  const text =
    rows.length === 0
      ? "No session is open on any item."
      : rows
          .map(
            (r) =>
              `${r.machine ?? "Machine not recorded"}: ${r.sessions
                .map((s) => `${s.itemId} (${[s.aiTool, s.state].filter(Boolean).join(", ")})`)
                .join("; ")}.`,
          )
          .join(" ");
  return { rows, text };
}

export type TimelineEntry = {
  /** ISO. */
  at: string;
  kind: "merged" | "progress" | "report";
  /** The items it is about. */
  itemIds: string[];
  text: string;
};

const dayKey = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(new Date(ms));

/**
 * What happened today, in the owner's day, newest first: a change merged, a
 * session's last progress, a session's own report. Each with its real time.
 */
export function buildTimeline(input: {
  items: readonly Item[];
  reports: readonly Pick<
    PrdSessionReport,
    "tab" | "updatedAt" | "state" | "claims" | "workingOn"
  >[];
  now: number;
  timeZone?: string;
}): { entries: TimelineEntry[]; text: string } {
  const timeZone = input.timeZone ?? "Europe/Zurich";
  const today = dayKey(input.now, timeZone);
  const isToday = (iso: string | null | undefined): iso is string => {
    if (!iso) return false;
    const t = Date.parse(iso);
    return Number.isFinite(t) && t <= input.now && dayKey(t, timeZone) === today;
  };
  const entries: TimelineEntry[] = [];

  // One entry per merged change, naming every item it carried.
  const merged = new Map<string, TimelineEntry>();
  for (const item of input.items) {
    const pr = item.pullRequest;
    if (!pr || pr.state !== "merged" || !isToday(pr.mergedAt)) continue;
    const key = pr.number !== null ? `#${pr.number}` : pr.branch;
    const entry = merged.get(key) ?? {
      at: pr.mergedAt,
      kind: "merged" as const,
      itemIds: [],
      text: "",
    };
    entry.itemIds.push(item.id);
    entry.text = `${key} merged into ${pr.base}: ${entry.itemIds.join(", ")}`;
    merged.set(key, entry);
  }
  entries.push(...merged.values());

  for (const item of input.items) {
    const s = item.session;
    if (!s || !isToday(s.lastProgressAt)) continue;
    entries.push({
      at: s.lastProgressAt,
      kind: "progress",
      itemIds: [item.id],
      text: `${item.id}: last progress${s.aiTool ? ` by ${s.aiTool}` : ""}${s.machine ? ` on ${s.machine}` : ""}`,
    });
  }

  for (const report of input.reports) {
    if (!isToday(report.updatedAt)) continue;
    const about = [...new Set([...report.workingOn, ...report.claims])];
    entries.push({
      at: report.updatedAt,
      kind: "report",
      itemIds: about,
      text: `A session wrote its report${about.length > 0 ? `, naming ${about.join(", ")}` : ""}`,
    });
  }

  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return {
    entries,
    text:
      entries.length === 0
        ? "Nothing is recorded for today yet."
        : `${entries.length} recorded today, newest first: ${entries.map((e) => e.text).join(". ")}.`,
  };
}

export type DependencyRow = {
  id: string;
  title: string;
  status: Item["status"];
  /** Items its own text names that are not verified, with their status. */
  waitsOn: Array<{ id: string; status: Item["status"] }>;
};

/**
 * For each item that is not verified: the other items its own text in the
 * PRD names that are not verified either. Items that name none are left out.
 * Most held-up first.
 */
export function dependencyView(items: readonly Item[]): { rows: DependencyRow[]; text: string } {
  const known = new Set(items.map((i) => i.id));
  const status = new Map(items.map((i) => [i.id, i.status]));
  const rows: DependencyRow[] = [];
  for (const item of items) {
    if (DONE.has(item.status)) continue;
    const named = itemIdsIn([item.body, item.stop].filter(Boolean).join("\n"), known).filter(
      (id) => id !== item.id && !DONE.has(status.get(id)!),
    );
    if (named.length === 0) continue;
    rows.push({
      id: item.id,
      title: item.title,
      status: item.status,
      waitsOn: named.map((id) => ({ id, status: status.get(id)! })),
    });
  }
  rows.sort((a, b) => b.waitsOn.length - a.waitsOn.length);
  return {
    rows,
    text:
      rows.length === 0
        ? "No unverified item names another unverified item."
        : rows.map((r) => `${r.id} names ${r.waitsOn.map((w) => w.id).join(", ")}`).join(". ") +
          ".",
  };
}

/** What one item names that is not verified: the answer to "what is holding R12?". */
export function holding(items: readonly Item[], id: string): DependencyRow["waitsOn"] {
  return dependencyView(items).rows.find((r) => r.id === id)?.waitsOn ?? [];
}
