/**
 * How far a project's PRD is, in the few words a list can hold. Pure, and safe
 * in a browser; the reading is lib/prd/progress-load.
 */
export type PrdProgress = {
  /** Items built, verified or live: the same three the PRD tab counts. */
  done: number;
  /** Of those, the ones whose proof is complete. */
  verified: number;
  total: number;
  /** The next item nothing links to yet. */
  next: string | null;
};

export type ProjectProgress = {
  id: string;
  name: string;
  /** "none": the project has no PRD. "unread": it could not be read just now. */
  prd: PrdProgress | "none" | "unread";
};

export function prdPercent(prd: PrdProgress): number {
  return prd.total > 0 ? Math.round((prd.done / prd.total) * 100) : 0;
}

/** "52 built, 3 verified of 165": the one wording for how far a plan is (R50). */
export function builtLine(p: { built: number; verified: number; total: number }): string {
  return `${p.built} built, ${p.verified} verified of ${p.total}`;
}

/** "12 of 40 built. Next: R9 Projects page": short enough for a phone's row. */
export function prdLine(prd: ProjectProgress["prd"]): string {
  if (prd === "none") return "No PRD yet. Write one and Loki builds from it.";
  if (prd === "unread") return "Its PRD could not be read just now.";
  const done = `${prd.done} of ${prd.total} built`;
  if (prd.next) return `${done}. Next: ${prd.next}`;
  return done;
}
