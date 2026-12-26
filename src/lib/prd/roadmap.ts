/**
 * A project's ROADMAP.md read as its plan (R47).
 *
 * Nearly every product keeps that file: "Now", "Next" and "Later" with lines
 * that are ticked when they are done (docs/architecture/
 * building-in-public-records.md). Until 26 Dec 2026 the plan page read only
 * docs/prd, so it said "No PRD yet" of projects with hundreds of planned
 * lines. It is the plan when a repository has no other: two lists of the same
 * work would drift apart. Pure.
 */
import { parseRoadmapMarkdown } from "@/lib/register/repo-records";
import { ROADMAP_FILE, WORDS_ID_FROM } from "./item-limits";
import type { ParsedPrd, PrdItem } from "./parse";

export const ROADMAP_TICK = `Ticked in ${ROADMAP_FILE}`;

const WORDS_IDS = 90_000;
const PHASE: Record<string, string> = {
  "in progress": "now",
  planned: "next",
  later: "later",
  done: "done",
};
const ANCHOR = /\s*\{#([\w.-]+)\}\s*$/;
const TITLE_MAX = 140;

/** The same words always give the same number, wherever the line stands. */
function numberOf(words: string): number {
  let h = 0x811c9dc5;
  for (const ch of words.toLowerCase().replace(/\s+/g, " ").trim())
    h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return WORDS_ID_FROM + (h % WORDS_IDS);
}

/** A line's first sentence, for a list; the whole line stays in the item's text. */
function shortTitle(line: string): string {
  const first = /^(.{12,}?)[.;:]\s/.exec(line)?.[1] ?? line.replace(/\.$/, "");
  if (first.length <= TITLE_MAX) return first;
  return `${first.slice(0, TITLE_MAX).replace(/\s+\S*$/, "")}…`;
}

type Line = {
  raw: string;
  /** The heading it stands under; null when the heading is the item itself. */
  under: string | null;
  about: string | null;
  status: string;
  done: boolean;
};

function linesOf(markdown: string): Line[] {
  return parseRoadmapMarkdown(markdown).flatMap((part): Line[] => {
    const status = part.status ?? "planned";
    const about = part.line;
    const steps = part.milestones ?? [];
    if (steps.length === 0)
      return [{ raw: part.title, under: null, about, status, done: status === "done" }];
    const under = part.title.replace(ANCHOR, "");
    return steps.map((s) => ({ raw: s.title, under, about, status, done: s.done === true }));
  });
}

export function parseRoadmapPlan(markdown: string): ParsedPrd {
  const used = new Set<string>();
  const items = linesOf(markdown).map(({ raw, under, about, status, done }, order): PrdItem => {
    const words = raw.replace(ANCHOR, "");
    let n = numberOf(`${under ?? ""}/${words}`);
    while (used.has(`R${n}`)) n = n + 1 < WORDS_ID_FROM + WORDS_IDS ? n + 1 : WORDS_ID_FROM;
    const byWords = `R${n}`;
    // "{#r12}" is a number the author gave. Any other mark is usually added
    // when the line is ticked, so the number stays the one from its words.
    const given = /\{#(r\d{1,4})\}\s*$/i.exec(raw)?.[1]!.toUpperCase();
    const id = given && !used.has(given) ? given : byWords;
    used.add(byWords).add(id);
    const title = shortTitle(words);
    const body = [words === title ? null : words, under ? `Part of “${under}”.` : null, about];
    return {
      id,
      alsoKnownAs: id === byWords ? [] : [byWords],
      phase: PHASE[status] ?? status,
      title,
      sections: [],
      mockups: null,
      tests: null,
      stop: null,
      body: body.filter(Boolean).join("\n\n") || null,
      order,
      track: "build",
      ...(done ? { doneBy: ROADMAP_TICK } : {}),
    };
  });
  return {
    title: /^#\s+(.+?)\s*#*\s*$/m.exec(markdown)?.[1] ?? "Roadmap",
    version: null,
    versionDate: null,
    items,
    decisions: [],
    stopPoints: [],
    phases: [],
    problems: [],
  };
}
