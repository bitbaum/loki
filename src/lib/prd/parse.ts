/**
 * Reads a PRD file into the things the PRD page shows: its items, decisions,
 * stop points and phases.
 *
 * A PRD is a Markdown file a person writes and reads. It is also the contract
 * a build follows, so a few of its shapes are fixed, and those are the only
 * ones read here (redesign PRD 0.9):
 *
 *   - the item index: a table under a heading that starts "Appendix D", with
 *     the columns ID · Phase · Item · Sections it needs · Mockups · Tests and
 *     evidence · Stop;
 *   - an item's own text: a list entry that opens with its ID in bold
 *     (`- **R12** …`), with its sub-entries;
 *   - decisions: table rows that open with `| D<n> |`;
 *   - stop points: the numbered list under a heading that contains
 *     "Stop points";
 *   - phases: headings of the form `### Phase 2: the app`;
 *   - two marks in an item's own text, each on a line of its own:
 *     `**Linked evidence:** #1832` names the merged pull request that built
 *     the item when that change did not carry its ID (R911), and
 *     `**Dropped 24 Dec 2026:** why` takes the item out of the build without
 *     erasing it.
 *
 * Everything else in the file is prose and stays prose. Pure: text in, data
 * out, no file or network access, so the same code reads a PRD from a
 * repository, an upload or a test.
 */

/** `R12`, `R0.1a`, `R-1`, `S0b`, `R16.3`. */
const ITEM_ID = /^(?:R-?\d+(?:\.\d+)?[a-z]?|S\d+[a-z]?)$/;

export type PrdTrack = "build" | "sign-up";

export type PrdItem = {
  /** The stable label: `R12`. */
  id: string;
  /** Other IDs the same index row names (`S0, S0b` gives `["S0b"]`). */
  alsoKnownAs: string[];
  /** The phase cell as written: "before", "0" to "4", "after the release", "II". */
  phase: string;
  title: string;
  /** Section references the row cites, as written ("9A", "0A.2", "7.4"). */
  sections: string[];
  /** The mockups cell as written, or null when the row says there are none. */
  mockups: string | null;
  /** The tests-and-evidence cell as written, or null. */
  tests: string | null;
  /** The stop cell as written, or null when the row has no real decision. */
  stop: string | null;
  /** The item's own text from the build plan, Markdown, or null if the plan has none. */
  body: string | null;
  /**
   * The comments this account's kept changes to the item came from, oldest
   * first (src/lib/prd/revise-item.ts). Absent when the item is as the file has it.
   */
  yourChanges?: string[];
  /** Added on the PRD page and not in the file yet (src/lib/prd/item-layer.ts). */
  added?: true;
  /**
   * Pull requests the file names as this item's evidence, for work merged
   * before the item was written or inside a change that carried another ID.
   * The link is a claim about where to look: the merge, its checks and the
   * walk are still read, and a number that is not merged counts for nothing.
   */
  linked?: number[];
  /** Why the item is no longer built, and since when, as the file says it. */
  dropped?: { when: string | null; reason: string };
  /**
   * Finished by someone's word, and whose: the line is ticked in ROADMAP.md
   * (roadmap.ts), marked done in a plan kept in Loki (own-plan.ts), or its
   * `- Now: built.` line says so. Merged work always counts before a word.
   */
  doneBy?: string;
  /** Where its `- Now:` line says an unfinished item stands. */
  says?: { state: "in-progress" | "held"; note: string };
  /** Position in the index, from 0. The index order is the build order within a phase. */
  order: number;
  /** Part II items (`S…`) are their own track and are never in the redesign's release. */
  track: PrdTrack;
};

export type PrdDecision = {
  id: string;
  decision: string;
  recommendation: string;
  why: string;
};

export type PrdStopPoint = { number: number; text: string };

export type PrdPhase = {
  /** The key items carry in their phase cell: "0", "1", … */
  key: string;
  /** "capacity and repair" */
  title: string;
};

export type ParsedPrd = {
  title: string | null;
  /** "5.1" from a line that opens `**Version 5.1**`. Null when the file names none. */
  version: string | null;
  /** The rest of the version line up to the first colon: "10 Dec 2026, about 15:00 Europe/Zurich". */
  versionDate: string | null;
  items: PrdItem[];
  decisions: PrdDecision[];
  stopPoints: PrdStopPoint[];
  phases: PrdPhase[];
  /**
   * Items the file marks as dropped. They are not in `items`, so nothing
   * counts, queues or builds them, and they stay on the page with the reason.
   */
  dropped?: PrdItem[];
  /** What the file should have and does not; shown on the page, never swallowed. */
  problems: string[];
};

/**
 * Split one table row into cells. A `|` inside a code span is text, not a
 * column: sheet names such as `v5-forgot|reset|verify-*` sit in these tables.
 */
export function splitTableRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let inCode = false;
  const text = line.trim();
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && text[i + 1] === "|") {
      cell += "|";
      i++;
      continue;
    }
    if (ch === "`") inCode = !inCode;
    if (ch === "|" && !inCode) {
      cells.push(cell.trim());
      cell = "";
      continue;
    }
    cell += ch;
  }
  cells.push(cell.trim());
  // A row is written `| a | b |`: the pieces before the first and after the
  // last bar are empty and are not cells.
  if (cells.length > 0 && cells[0] === "") cells.shift();
  if (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  return cells;
}

const isSeparatorRow = (cells: string[]) =>
  cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c));

/** "—", "-", "none" and an empty cell all mean the row has nothing there. */
function cellOrNull(cell: string | undefined): string | null {
  const text = (cell ?? "").trim();
  if (text === "" || /^[—–-]$/.test(text)) return null;
  return text;
}

/** Strip the Markdown a title does not need on a checklist row. */
function plainText(markdown: string): string {
  return markdown
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** "9A, 0.8, 0.9" and "5 items 13 to 16" and "Part II 2.1, 2.7" → the references as written. */
function splitSections(cell: string | null): string[] {
  if (!cell) return [];
  return cell
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function headingLevel(line: string): number {
  const m = /^(#{1,6})\s/.exec(line);
  return m ? m[1].length : 0;
}

function parseIndex(lines: string[], problems: string[]): PrdItem[] {
  const start = lines.findIndex((l) => /^#{1,6}\s+Appendix D\b/i.test(l));
  if (start === -1) {
    problems.push('No item index: the file has no heading that starts "Appendix D".');
    return [];
  }
  const startLevel = headingLevel(lines[start]);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const level = headingLevel(lines[i]);
    if (level > 0 && level <= startLevel) {
      end = i;
      break;
    }
  }

  const items: PrdItem[] = [];
  const seen = new Set<string>();
  let header: string[] | null = null;
  for (let i = start + 1; i < end; i++) {
    const line = lines[i];
    if (!line.trimStart().startsWith("|")) continue;
    const cells = splitTableRow(line);
    if (isSeparatorRow(cells)) continue;
    if (!header) {
      if (/^id$/i.test(cells[0] ?? "")) header = cells.map((c) => c.toLowerCase());
      continue;
    }
    const ids = (cells[0] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (ids.length === 0 || !ids.every((id) => ITEM_ID.test(id))) {
      problems.push(`Item index, line ${i + 1}: "${cells[0] ?? ""}" is not an item ID.`);
      continue;
    }
    if (cells.length < 3) {
      problems.push(`Item index, line ${i + 1}: ${ids[0]} has no phase or title.`);
      continue;
    }
    // Aliases match the same build evidence as a primary ID. Reject the
    // entire ambiguous row before any of its new IDs can enter the index.
    const duplicate = ids.find((id, index) => seen.has(id) || ids.indexOf(id) !== index);
    if (duplicate) {
      problems.push(`Item index, line ${i + 1}: ${duplicate} is listed twice.`);
      continue;
    }
    for (const id of ids) seen.add(id);
    items.push({
      id: ids[0],
      alsoKnownAs: ids.slice(1),
      phase: cells[1].trim(),
      title: plainText(cells[2]),
      sections: splitSections(cellOrNull(cells[3])),
      mockups: cellOrNull(cells[4]),
      tests: cellOrNull(cells[5]),
      stop: cellOrNull(cells[6]),
      body: null,
      order: items.length,
      track: ids[0].startsWith("S") ? "sign-up" : "build",
    });
  }
  if (!header) problems.push("The item index has no table with an ID column.");
  return items;
}

/**
 * An item's own text: the list entry that opens with its bold ID, through the
 * line before the next entry at the same indent, or the next heading.
 */
function parseBodies(lines: string[]): Map<string, string> {
  const bodies = new Map<string, string>();
  const opener = /^(\s*)-\s+\*\*((?:R-?\d+(?:\.\d+)?[a-z]?|S\d+[a-z]?))\b[^*]*\*\*/;
  for (let i = 0; i < lines.length; i++) {
    const m = opener.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    const id = m[2];
    if (bodies.has(id)) continue;
    const collected = [lines[i].slice(indent)];
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      if (headingLevel(next) > 0) break;
      if (next.trim() !== "") {
        const nextIndent = next.length - next.trimStart().length;
        if (nextIndent <= indent) break;
      }
      collected.push(next.length >= indent ? next.slice(indent) : next.trimStart());
    }
    while (collected.length > 0 && collected[collected.length - 1].trim() === "") collected.pop();
    bodies.set(id, collected.join("\n"));
  }
  return bodies;
}

function parseDecisions(lines: string[]): PrdDecision[] {
  const decisions: PrdDecision[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (!/^\|\s*D\d+\s*\|/.test(line)) continue;
    const cells = splitTableRow(line);
    if (cells.length < 3 || seen.has(cells[0])) continue;
    seen.add(cells[0]);
    decisions.push({
      id: cells[0],
      decision: cells[1],
      recommendation: cells[2],
      why: cells[3] ?? "",
    });
  }
  return decisions;
}

function parseStopPoints(lines: string[]): PrdStopPoint[] {
  // A chapter heading may name the stop points too ("Start state, gates and
  // stop points"); the list sits under the heading that is followed by one.
  for (let start = 0; start < lines.length; start++) {
    if (headingLevel(lines[start]) === 0 || !/stop points/i.test(lines[start])) continue;
    const points: PrdStopPoint[] = [];
    for (let i = start + 1; i < lines.length; i++) {
      if (headingLevel(lines[i]) > 0 || /^---\s*$/.test(lines[i])) break;
      const m = /^(\d+)\.\s+(.*)$/.exec(lines[i]);
      if (m) points.push({ number: Number(m[1]), text: m[2].trim() });
    }
    if (points.length > 0) return points;
  }
  return [];
}

function parsePhases(lines: string[]): PrdPhase[] {
  const phases: PrdPhase[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const m = /^#{2,4}\s+Phase\s+([0-9]+)\s*:\s*(.+)$/.exec(line);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    // "capacity and repair (before any redesign code)" → "capacity and repair"
    const title = m[2].replace(/\s*\([^)]*\)\s*$/, "").trim();
    phases.push({ key: m[1], title });
  }
  return phases;
}

const LINKED_MARK = /\*\*Linked evidence:\*\*([^\n]*)/g;
const DROPPED_MARK = /\*\*Dropped(?:\s+([^:*\n]+))?:\*\*[ \t]*([^\n]*)/;

/** The pull request numbers an item's text links as its evidence. */
export function linkedEvidence(body: string | null | undefined): number[] {
  const numbers = new Set<number>();
  for (const line of (body ?? "").matchAll(LINKED_MARK)) {
    for (const m of line[1].matchAll(/#(\d+)\b/g)) numbers.add(Number(m[1]));
  }
  return [...numbers];
}

/** The mark that drops an item, or null. A mark with no reason drops nothing. */
export function droppedMark(
  body: string | null | undefined,
): { when: string | null; reason: string } | null {
  const m = body?.match(DROPPED_MARK);
  const reason = m?.[2].trim();
  return m && reason ? { when: m[1]?.trim() || null, reason } : null;
}

const NOW_MARK = /^[ \t]*[-*][ \t]+Now:[ \t]*(built|in-progress|held)\b[.:,;]?[ \t]*([^\n]*)/m;

/** The word an item carries when its own `- Now: built.` line says so. */
export const SAID_BUILT = "The plan says it is built";

/** What an item's own `- Now: held. Email cost.` line says of it. */
export function saidNow(body: string | null | undefined): Pick<PrdItem, "doneBy" | "says"> {
  const m = body?.match(NOW_MARK);
  if (!m) return {};
  if (m[1] === "built") return { doneBy: SAID_BUILT };
  const note = m[2]!.replace(/^[\s—–-]+/, "").trim();
  return { says: { state: m[1] as "in-progress" | "held", note } };
}

export function parsePrd(markdown: string): ParsedPrd {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const problems: string[] = [];

  const titleLine = lines.find((l) => /^#\s+\S/.test(l));
  const versionLine = lines.find((l) => /^\*\*Version\s+[\d.]+\*\*/.test(l));
  const versionMatch = versionLine
    ? /^\*\*Version\s+([\d.]+)\*\*[,\s]*(.*)$/.exec(versionLine)
    : null;
  // The date runs to the first colon that ends a clause ("15:00" is a time,
  // ": version 5 plus …" is the start of the description), or to the end of
  // its sentence: "15 December 2026. This is a public specification." once
  // put the whole paragraph beside the title.
  const versionDate = versionMatch
    ? versionMatch[2]
        .split(/:\s|\.\s+(?=[A-Z])/)[0]
        .replace(/[.:]$/, "")
        .trim()
    : "";

  const items = parseIndex(lines, problems);
  const bodies = parseBodies(lines);
  const dropped: PrdItem[] = [];
  for (const item of items) {
    item.body = bodies.get(item.id) ?? null;
    const linked = linkedEvidence(item.body);
    if (linked.length > 0) item.linked = linked;
    Object.assign(item, saidNow(item.body));
    const mark = droppedMark(item.body);
    if (mark) dropped.push({ ...item, dropped: mark });
    else if (/\*\*Dropped\b[^*\n]*\*\*/.test(item.body ?? ""))
      problems.push(`${item.id} is marked dropped without a reason, so it is still listed.`);
  }
  const droppedIds = new Set(dropped.map((d) => d.id));

  return {
    title: titleLine ? titleLine.replace(/^#\s+/, "").trim() : null,
    version: versionMatch ? versionMatch[1].replace(/\.$/, "") : null,
    versionDate: versionDate || null,
    items: items.filter((i) => !droppedIds.has(i.id)),
    ...(dropped.length > 0 ? { dropped } : {}),
    decisions: parseDecisions(lines),
    stopPoints: parseStopPoints(lines),
    phases: parsePhases(lines),
    problems,
  };
}

/** The ID pattern, for code that looks for IDs in branch names and titles. */
export function isPrdItemId(text: string): boolean {
  return ITEM_ID.test(text);
}

/**
 * The version line's date and time as a person reads it: "10 Dec 2026,
 * 23:32". The zone word and "about" are dropped; the time is kept (the page
 * once cut the line at its first comma and lost it).
 */
export function versionWhen(versionDate: string | null): string | null {
  if (!versionDate) return null;
  const when = versionDate
    .replace(/\babout\s+/i, "")
    .replace(/\s+[A-Z][A-Za-z]+\/[A-Za-z_]+\b.*$/, "")
    .replace(/[\s,;]+$/, "")
    .trim();
  return when || null;
}
