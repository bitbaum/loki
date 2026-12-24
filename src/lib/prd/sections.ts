/**
 * A PRD file as the sections a person reads it in (redesign PRD R5.6, "Read
 * the full PRD"): split at its level-two headings, with what comes before
 * the first one as the opening. One section at a time is what a phone can
 * show; the whole of a long PRD in one piece is not.
 */
export type PrdSection = {
  index: number;
  /** The heading's words, or "Opening" for what comes before the first. */
  title: string;
  /** 1 for the opening, 2 for a section. */
  level: number;
  /** The section as written, its heading included. */
  text: string;
};

export type SectionIndex = Array<{
  index: number;
  title: string;
  level: number;
  /** Its own headings, for opening the section at one of them. */
  parts?: string[];
}>;

/** A heading as a reader shows it: without the marks inside it. */
const plainHeading = (words: string) => words.replace(/[*_`]/g, "").trim();

/** What a list of the sections shows, without their text. */
export function sectionIndex(sections: readonly PrdSection[]): SectionIndex {
  return sections.map(({ index, title, level, text }) => {
    const parts: string[] = [];
    let fenced = false;
    for (const line of text.split("\n")) {
      if (/^(```|~~~)/.test(line)) fenced = !fenced;
      const heading = fenced ? null : /^#{3,4}\s+(.+?)\s*#*$/.exec(line);
      if (heading) parts.push(plainHeading(heading[1]!));
    }
    return { index, title, level, ...(parts.length > 0 ? { parts } : {}) };
  });
}

/** "7.11 Shared compute" and "7. Machines" → "7.11", "7". */
const headingNumber = (title: string) =>
  /^(?:Part\s+|Appendix\s+|Section\s+)?((?:\d+[A-Z]?|[A-Z]|[IVX]+)(?:\.\d+[a-z]?)*)[.:)]?(?:\s|$)/.exec(
    title,
  )?.[1] ?? null;

/**
 * Where a cited section number ("9A", "7.10", "0A.5") is written: its section,
 * and the heading in it when it has one of its own. A number that is deeper
 * than any heading opens the closest one above it. Null: no such heading.
 */
export function findCited(
  sections: SectionIndex,
  cited: string,
): { section: number; part?: string } | null {
  let number = /^(\d+[A-Z]?(?:\.\d+[a-z]?)*|[A-Z](?:\.\d+)+)\b/.exec(cited.trim())?.[1];
  while (number) {
    for (const s of sections) {
      const part = s.parts?.find((p) => headingNumber(p) === number);
      if (part) return { section: s.index, part };
      if (s.level === 2 && headingNumber(s.title) === number) return { section: s.index };
    }
    if (!number.includes(".")) return null;
    number = number.replace(/\.[^.]+$/, "");
  }
  return null;
}

/** The order a plan reads in (R54): what each part is called in its headings. */
const ORDER: Array<[name: string, heading: RegExp]> = [
  ["the vision", /\bvision\b/i],
  ["the approach", /\bapproach\b/i],
  ["the open queue", /\bopen queue\b|\bbuild plan\b/i],
  ["Done", /^(?:[\d.]+\s+)?done\b/i],
];

/** Says when these parts stand in another order; parts it does not have are not missed. */
export function orderProblem(sections: SectionIndex): string | null {
  const found = ORDER.flatMap(([name, heading]) => {
    const at = sections.findIndex((s) => s.level === 2 && heading.test(s.title));
    return at < 0 ? [] : [{ name, at }];
  });
  const wrong = found.find((part, i) => i > 0 && part.at < found[i - 1]!.at);
  if (!wrong) return null;
  const before = found[found.indexOf(wrong) - 1]!;
  return `The plan reads out of order: ${wrong.name} stands before ${before.name}.`;
}

export function splitSections(markdown: string): PrdSection[] {
  const lines = markdown.split("\n");
  const sections: PrdSection[] = [];
  let title = "Opening";
  let level = 1;
  let body: string[] = [];
  let fenced = false;
  const close = () => {
    const text = body.join("\n").trim();
    if (text) sections.push({ index: sections.length, title, level, text });
  };
  for (const line of lines) {
    if (/^(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^##\s+(.+?)\s*#*$/.exec(line);
    if (heading) {
      close();
      title = plainHeading(heading[1]!);
      level = 2;
      body = [line];
    } else body.push(line);
  }
  close();
  return sections;
}
