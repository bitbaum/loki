/**
 * What a PRD item is based on (R138.4): the person's own words with their
 * date, what was found and when, and the items it names. Read from the PRD
 * as written; an item whose text says nothing of it says so. Pure.
 */
import { itemIdsIn } from "@/lib/prompts/item-ids";
import { splitSections } from "./sections";

export type PrdSource =
  | { kind: "words"; who: string; when: string | null; quote: string }
  | { kind: "asked"; who: string; when: string }
  | { kind: "found"; when: string | null; text: string };

export type PrdItemOrigin = {
  sources: PrdSource[];
  /** Items its text names: what it came from or goes with. */
  named: string[];
  /** The section to read it in, as the page's reader numbers them. */
  section: { index: number; title: string } | null;
};

const DAY = String.raw`\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?: \d{4})?`;
const TIME = String.raw`\d{1,2}:\d{2}`;
const WHEN = new RegExp(`${DAY}(?:,? (?:about )?${TIME})?|${TIME}`);
/** "(G 22 Dec 23:26, 23 Dec 02:27)", "(G, 21 Dec 2026, 12:45)". */
const ASKED = new RegExp(
  String.raw`\(([A-Z][\w .]{0,24}?),? ((?:${DAY}|${TIME})[^();]{0,60})[^()]*\)`,
  "g",
);
/** `G's words (02:27): "…"`, `G: "…"`. */
const WORDS =
  /\b([A-Z][\w.]{0,24})(?:'s words)?\s*(?:\(([^)]{3,60})\))?\s*:\s*(["“][^"”]{12,900}["”](?:\s*["“][^"”]{12,900}["”])*)/g;
const FOUND =
  /\*{0,2}(?:Seen|Found|Finding|Evidence|Repro)\b\*{0,2}\s*(?:\(([^)]{3,80})\))?:?\*{0,2}:?\s+(.{20,600})/g;
const FOUND_BY = /\(([^()]*), found by ([^()]+)\)/;
/** Words before a colon that are labels, not people. */
const NOT_A_PERSON =
  /^(?:Cause|Fix|Rule|Repro|Seen|Example|Note|Requirement|Acceptance|Today|Tests?|Why|The|This|It|Status|Label|Title)\b/;

const SHOWN = 6;

function blocksOf(lines: string[], id: string): string[] {
  const safe = id.replace(/[.]/g, "\\.");
  const heading = new RegExp(String.raw`^(#{2,6})\s.*(?<![\w.])${safe}(?![\w.-])`);
  const entry = new RegExp(String.raw`^(\s*)-\s+\*\*${safe}\*\*`);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const h = heading.exec(lines[i]!);
    const e = h ? null : entry.exec(lines[i]!);
    if (!h && !e) continue;
    const block = [lines[i]!];
    for (let j = i + 1; j < lines.length && j - i < 80; j++) {
      const next = lines[j]!;
      if (/^#{1,6}\s/.test(next)) break;
      if (e && next.trim() && next.length - next.trimStart().length <= e[1]!.length) break;
      block.push(next);
    }
    out.push(block.join("\n"));
  }
  return out;
}

export function itemOrigin(markdown: string, id: string): PrdItemOrigin {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks = blocksOf(lines, id);
  const sources: PrdSource[] = [];
  const add = (s: PrdSource) => {
    if (sources.length < SHOWN && !sources.some((o) => JSON.stringify(o) === JSON.stringify(s)))
      sources.push(s);
  };
  for (const block of blocks) {
    const first = block.split("\n")[0]!;
    const headWhen = WHEN.exec(first)?.[0] ?? null;
    for (const m of block.matchAll(WORDS)) {
      if (NOT_A_PERSON.test(m[1]!)) continue;
      add({
        kind: "words",
        who: m[1]!,
        when: m[2] ?? headWhen,
        quote: m[3]!.replace(/["“”]\s*["“”]/g, " … ").replace(/^["“]|["”]$/g, ""),
      });
    }
    const by = FOUND_BY.exec(first);
    if (by) add({ kind: "found", when: by[1]!.trim(), text: `Found by ${by[2]!.trim()}.` });
    for (const m of first.matchAll(ASKED)) add({ kind: "asked", who: m[1]!, when: m[2]!.trim() });
    for (const m of block.matchAll(FOUND))
      add({ kind: "found", when: m[1] ?? headWhen, text: m[2]!.replace(/[*`]/g, "").trim() });
  }
  const opening = blocks[0]?.split("\n")[0];
  const section = opening
    ? (splitSections(markdown).find((s) => s.text.includes(opening)) ?? null)
    : null;
  return {
    sources,
    named: itemIdsIn(blocks.join("\n"))
      .filter((other) => other !== id && !other.startsWith(`${id}.`) && !id.startsWith(`${other}.`))
      .slice(0, 12),
    section: section ? { index: section.index, title: section.title } : null,
  };
}
