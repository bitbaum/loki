/**
 * Nothing is abandoned silently (PRD compute-continuity R941).
 *
 * Work that nobody has touched for 14 days is listed, oldest first: a pushed
 * branch that is not merged (an open pull request or a draft is a branch on
 * the mirror), a drawing the owner changed and never had built, and a plan
 * with items nobody started, once for the whole plan. Each has
 * three presses: continue it, park it with a reason, or drop it. A thing
 * leaves the open list only by one of the three, or by being touched again.
 *
 * A decision is tied to the state the thing was in when it was made (`mark`:
 * the branch's tip, or the time of the newest change to a drawing). Work on
 * a parked thing that then stops again brings it back.
 *
 * Pure: the caller reads the mirror, the walkthrough and the decisions.
 */
export const LEFT_AFTER_DAYS = 14;
const DAY_MS = 24 * 3_600_000;

export const LEFT_KINDS = ["branch", "piece", "plan"] as const;
export type LeftKind = (typeof LEFT_KINDS)[number];
export type LeftDecision = "parked" | "dropped";

export type BranchTip = {
  name: string;
  sha: string;
  /** ISO time of the newest commit, or null when the mirror gives none. */
  at: string | null;
  /** The first line of the newest commit. */
  title: string;
};

export type ChangedPiece = {
  pathId: string;
  title: string;
  /** ISO time of the newest kept change. */
  at: string;
  /** How many changes the owner made. */
  changes: number;
};

/** A plan with items no branch, session or merge has touched. */
export type UnstartedPlan = {
  slug: string;
  title: string;
  /** ISO time its file last changed. */
  at: string;
  items: string[];
};

export type Decision = {
  kind: LeftKind;
  ref: string;
  mark: string;
  decision: LeftDecision;
  reason: string | null;
  decidedAt: string;
};

export type LeftThing = {
  kind: LeftKind;
  /** The branch's name or the piece's id. */
  ref: string;
  /** What a decision is tied to. */
  mark: string;
  title: string;
  /** Last touched, ISO. */
  at: string;
  days: number;
  /** PRD items the branch's name or newest commit carries. */
  items: string[];
  /**
   * The default branch has a change with the same first line as this
   * branch's newest commit: it may be merged already (a squash merge leaves
   * no other trace on the mirror). A hint, never a verdict.
   */
  maybeMerged: boolean;
  state: "open" | LeftDecision;
  reason: string | null;
};

export type LeftBehind = {
  open: LeftThing[];
  parked: LeftThing[];
  dropped: LeftThing[];
  days: number;
};

/** A merged title with its number taken off: "feat: x (#12)" gives "feat: x". */
const bare = (title: string) =>
  title
    .replace(/\s*\(#\d+\)\s*$/, "")
    .trim()
    .toLowerCase();

export function leftBehind(input: {
  branches: readonly BranchTip[];
  /** First lines of recent commits on the default branch. */
  mergedTitles: readonly string[];
  pieces: readonly ChangedPiece[];
  plans?: readonly UnstartedPlan[];
  decisions: readonly Decision[];
  itemIdsOf: (branch: BranchTip) => string[];
  now: Date;
  days?: number;
}): LeftBehind {
  const days = input.days ?? LEFT_AFTER_DAYS;
  const now = input.now.getTime();
  const merged = new Set(input.mergedTitles.map(bare).filter((t) => t.length > 0));
  const decided = new Map(input.decisions.map((d) => [`${d.kind}\n${d.ref}\n${d.mark}`, d]));
  const things: LeftThing[] = [];
  const add = (t: Omit<LeftThing, "days" | "state" | "reason">) => {
    const at = Date.parse(t.at);
    if (!Number.isFinite(at)) return;
    const age = Math.floor((now - at) / DAY_MS);
    if (age < days) return;
    const d = decided.get(`${t.kind}\n${t.ref}\n${t.mark}`);
    things.push({ ...t, days: age, state: d?.decision ?? "open", reason: d?.reason ?? null });
  };
  for (const b of input.branches) {
    // No time on the mirror: its age is not known, and unknown is not "old".
    if (!b.at) continue;
    add({
      kind: "branch",
      ref: b.name,
      mark: b.sha,
      title: b.title || b.name,
      at: b.at,
      items: input.itemIdsOf(b),
      maybeMerged: merged.has(bare(b.title)),
    });
  }
  for (const p of input.pieces)
    add({
      kind: "piece",
      ref: p.pathId,
      mark: p.at,
      title: p.title,
      at: p.at,
      items: [],
      maybeMerged: false,
    });
  // One line for a plan, not one for each of its items: nobody decides on forty lines.
  for (const p of input.plans ?? [])
    if (p.items.length > 0)
      add({
        kind: "plan",
        ref: p.slug,
        mark: p.at,
        title: p.title,
        at: p.at,
        items: p.items,
        maybeMerged: false,
      });
  things.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return {
    open: things.filter((t) => t.state === "open"),
    parked: things.filter((t) => t.state === "parked"),
    dropped: things.filter((t) => t.state === "dropped"),
    days,
  };
}

export const CONTINUE_PROMPT_MAX = 1200;

/** "Continue it": what an agent is told about a branch nobody touched. */
export function continueBranchPrompt(
  t: Pick<LeftThing, "ref" | "title" | "days" | "items">,
): string {
  return [
    `The branch ${t.ref} has not been touched for ${t.days} days and is not merged. Its newest commit: "${t.title.slice(0, 200)}".`,
    t.items.length ? `It carries PRD item ${t.items.slice(0, 6).join(", ")}.` : null,
    "Read what it changes and why. First check whether the default branch already has this work: if it does, say so and change nothing.",
    "Otherwise bring it up to date with the default branch, finish what is unfinished, run the repository's checks, and open one pull request (or update the open one).",
    "If it cannot be finished, say in one paragraph what blocks it. Do not delete the branch.",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, CONTINUE_PROMPT_MAX);
}
