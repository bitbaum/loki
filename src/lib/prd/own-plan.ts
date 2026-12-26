/**
 * A plan that is kept in Loki itself (R47): for a project with no plan file,
 * also one with no repository at all. Whoever starts something writes down
 * what they want to make, sees what is done and what comes next, and needs
 * nothing else first. It is the same layer of changes every plan has
 * (item-layer.ts), over an empty list, kept once for the project's owner so
 * everybody on the project sees one plan. Pure.
 */
import type { ParsedPrd } from "./parse";

export const OWN_PLAN_SLUG = "in-loki";
export const OWN_PLAN_FILE = "Kept in Loki";

/** Where its changes are filed: by project, so a repository that comes later changes nothing. */
export const ownPlanPlace = (projectId: string) => `project:${projectId}`;

export const OWN_PLAN_PHASES = [
  { key: "now", label: "Now" },
  { key: "next", label: "Next" },
  { key: "later", label: "Later" },
];

export const emptyPlan = (): ParsedPrd => ({
  title: "Plan",
  version: null,
  versionDate: null,
  items: [],
  decisions: [],
  stopPoints: [],
  phases: [],
  problems: [],
});

const DONE_MARK = /\*\*Done(?:\s+([^:*\n]+))?:\*\*[ \t]*([^\n]*)/;

/** Who said an item of this plan is finished, for the item's evidence line. */
export function doneMark(body: string | null | undefined): string | null {
  const m = body?.match(DONE_MARK);
  if (!m) return null;
  return [`Marked done${m[1] ? ` ${m[1].trim()}` : ""}`, m[2]!.trim()].filter(Boolean).join(": ");
}

/** The item's text, marked done. `words`: how it was checked, or where it is. */
export function withDone(body: string | null, when: string, words: string): string {
  const was = (body ?? "").replace(DONE_MARK, "").trim();
  return `${was}\n\n**Done ${when}:** ${words.replace(/\s+/g, " ").trim()}`.trim();
}
