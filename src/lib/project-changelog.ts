/**
 * A project's changelog on its Overview (redesign PRD 9C.3, item R9.1): what
 * was built, when, and by which AI tool. It is put together from what already
 * records work, never typed: the repository's commits, Loki's own runs that
 * ended in success with a report of what was done, and the reports sessions
 * left. Pure.
 *
 * "By which AI tool" is said only where it is recorded: a run names its tool;
 * a commit names it when its message carries a co-author line for one. A
 * commit with neither says nothing about who wrote it.
 */
import { itemIdsOf } from "@/lib/prd/status";

export type ChangelogEntry = {
  key: string;
  /** ISO. */
  at: string;
  /** One line. */
  text: string;
  /** The AI tool, by its name; null when not recorded. */
  by: string | null;
  source: "commit" | "run" | "report";
  /** The run it came from, when it is one. */
  runId: string | null;
  /** The pull request a commit names, and the plan items it carries. */
  pr: number | null;
  items: string[];
};

/** Where one pull request's line stands on the Overview; a plan item links here. */
export function changeAnchor(pr: number): string {
  return `change-${pr}`;
}

export const CHANGELOG_SHOWN = 8;

const firstLine = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean) ?? "";

/** "feat(prd): the page says …" → "The page says …": the change, not its label. */
export function changeHeadline(message: string): string {
  const line = firstLine(message)
    .replace(/^(\[[^\]]+\]\s*)+/, "")
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, "")
    .replace(/\s*\(#\d+\)$/, "");
  return line ? line.charAt(0).toUpperCase() + line.slice(1) : "";
}

/** The AI tool a commit names as co-author, by the names given; null when none. */
export function commitAiTool(
  message: string,
  toolWords: ReadonlyArray<{ word: RegExp; name: string }>,
): string | null {
  const trailer = /^co-authored-by:\s*(.+)$/im.exec(message)?.[1] ?? "";
  if (!trailer) return null;
  return toolWords.find((t) => t.word.test(trailer))?.name ?? null;
}

const same = (a: string, b: string) =>
  a
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim() ===
  b
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function projectChangelog(input: {
  commits: ReadonlyArray<{ sha: string; message: string; atMs: number }> | null;
  runs: ReadonlyArray<{
    id: string;
    adapter: string;
    outcome: string | null;
    finishedAt: Date | null;
    done: string | null;
  }>;
  reports: ReadonlyArray<{ date: string; done: string }>;
  aiToolNames: Readonly<Record<string, string>>;
  toolWords: ReadonlyArray<{ word: RegExp; name: string }>;
  limit?: number;
}): { entries: ChangelogEntry[]; more: number } {
  const entries: ChangelogEntry[] = [];
  for (const commit of input.commits ?? []) {
    const text = changeHeadline(commit.message);
    if (!text || !Number.isFinite(commit.atMs)) continue;
    entries.push({
      key: `commit:${commit.sha}`,
      at: new Date(commit.atMs).toISOString(),
      text,
      by: commitAiTool(commit.message, input.toolWords),
      source: "commit",
      runId: null,
      pr: Number(/\(#(\d+)\)\s*$/.exec(firstLine(commit.message))?.[1]) || null,
      items: itemIdsOf({ title: firstLine(commit.message), branch: "" }),
    });
  }
  for (const run of input.runs) {
    // Only work that ended well and said what it did: a failed run built nothing.
    const text = firstLine(run.done ?? "");
    if (run.outcome !== "success" || !run.finishedAt || !text) continue;
    entries.push({
      key: `run:${run.id}`,
      at: run.finishedAt.toISOString(),
      text,
      by: input.aiToolNames[run.adapter] ?? null,
      source: "run",
      runId: run.id,
      pr: null,
      items: [],
    });
  }
  for (const [i, report] of input.reports.entries()) {
    const at = Date.parse(report.date);
    const text = firstLine(report.done ?? "");
    // A report with no readable date cannot be placed in time: left out.
    if (!text || !Number.isFinite(at)) continue;
    // The same work reported twice (a run and its hand-off) is one entry.
    if (entries.some((e) => same(e.text, text))) continue;
    entries.push({
      key: `report:${i}:${report.date}`,
      at: new Date(at).toISOString(),
      text,
      by: null,
      source: "report",
      runId: null,
      pr: null,
      items: [],
    });
  }
  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const limit = input.limit ?? CHANGELOG_SHOWN;
  return { entries: entries.slice(0, limit), more: Math.max(0, entries.length - limit) };
}
