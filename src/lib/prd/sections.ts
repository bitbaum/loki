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
      title = heading[1]!.replace(/[*_`]/g, "").trim();
      level = 2;
      body = [line];
    } else body.push(line);
  }
  close();
  return sections;
}
