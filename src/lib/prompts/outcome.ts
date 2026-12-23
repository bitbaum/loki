/**
 * What came of a prompt, in one word and one line (R138.6): from the commits
 * made for it, their checks, and how long the session worked. Pure.
 */
export type CommitChecks = "passed" | "failed" | "running" | "none" | null;

export type OutcomeInput = {
  at: number;
  /** The last thing the session did for it; null while nothing is known. */
  lastAt: number | null;
  outputTokens: number | null;
  /** Newest first; checks null: not read. */
  commits: ReadonlyArray<{ items: readonly string[]; checks?: CommitChecks }>;
  /** The same items were asked for again within a day. */
  askedAgain: boolean;
  now: number;
};

export type PromptGrade =
  "delivered" | "committed" | "checking" | "needs-more" | "no-commit" | "working" | "unknown";

export const GRADE_WORDS: Record<PromptGrade, string> = {
  delivered: "Delivered",
  committed: "Committed",
  checking: "Being checked",
  "needs-more": "Needed more",
  "no-commit": "No commit",
  working: "Working",
  unknown: "Not known",
};

/** Quiet for this long: the work on it is over. */
const OVER_AFTER_MS = 15 * 60_000;

export function gradePrompt(o: OutcomeInput): PromptGrade {
  if (o.lastAt !== null && o.now - o.lastAt < OVER_AFTER_MS) return "working";
  const checks = o.commits.find((c) => c.checks && c.checks !== "none")?.checks;
  if (o.commits.length) {
    if (checks === "failed" || o.askedAgain) return "needs-more";
    // Only a check that passed says it works; a commit alone says it is there.
    return checks === "passed" ? "delivered" : checks === "running" ? "checking" : "committed";
  }
  return o.lastAt === null ? "unknown" : "no-commit";
}

const minutes = (ms: number) => {
  const m = Math.round(ms / 60_000);
  if (m < 1) return "under a minute";
  if (m < 90) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
};

/** "3 commits, checks passed · 42 min · 18k tokens written". Only what is known. */
export function outcomeLine(o: OutcomeInput): string {
  const checks = o.commits.find((c) => c.checks && c.checks !== "none")?.checks;
  const n = o.commits.length;
  return [
    n
      ? `${n} commit${n === 1 ? "" : "s"}${checks ? `, checks ${checks === "running" ? "still running" : checks}` : ""}`
      : null,
    o.askedAgain ? "asked for again within a day" : null,
    o.lastAt !== null && o.lastAt > o.at ? minutes(o.lastAt - o.at) : null,
    o.outputTokens
      ? `${o.outputTokens >= 1000 ? `${Math.round(o.outputTokens / 1000)}k` : o.outputTokens} tokens written`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Whether a later prompt within a day names one of the same items. */
export function askedAgain(
  prompt: { at: number; items: readonly string[]; sender: string | null },
  others: ReadonlyArray<{ at: number; items: readonly string[]; sender: string | null }>,
): boolean {
  return (
    prompt.items.length > 0 &&
    prompt.items.length <= 3 &&
    others.some(
      (o) =>
        o.at > prompt.at &&
        o.at - prompt.at < 24 * 60 * 60_000 &&
        o.sender === "person" &&
        o.items.some((i) => prompt.items.includes(i)),
    )
  );
}
