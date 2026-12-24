/**
 * The end of an AI tool's limit (PRD compute-continuity R905). At a tenth left
 * Loki says so, while there is still room to save or hand over. The last
 * twentieth is kept for that: nothing starts by itself on the tool any more,
 * and a person still can. Only a share the tool itself reported counts: "out",
 * "too many requests" and an old reading are never turned into one. Pure.
 */
const LOW_SHARE = 0.1;
const KEPT_SHARE = 0.05;

export type Allowance = "fine" | "low" | "kept";

/** `left` is the reported share, 0 to 1; null or undefined when nobody reported one. */
export function allowanceOf(left: number | null | undefined): Allowance {
  if (typeof left !== "number") return "fine";
  // 1 - 0.95 is a little over 0.05.
  const share = Math.round(left * 1000) / 1000;
  return share <= KEPT_SHARE ? "kept" : share <= LOW_SHARE ? "low" : "fine";
}

export const KEPT_WORDS = "the last of its limit is kept to finish and save open work";
