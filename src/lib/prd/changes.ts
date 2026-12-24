/**
 * A PRD's change list (redesign PRD R5.8): one line per version, newest
 * first, in a file beside the PRD. The page shows it so a person sees what
 * was added and when, and whether the build has caught up.
 *
 *   - **5.9**, 10 Dec 2026, 23:32: added R5.8, PRD versions tracked while a build runs.
 */
export type PrdChange = {
  version: string;
  /** "10 Dec 2026, 23:32", as written. */
  when: string;
  /** What changed, one sentence. */
  text: string;
};

export const PRD_CHANGES_FILE = "PRD-CHANGES.md";

export function parsePrdChanges(markdown: string): PrdChange[] {
  const changes: PrdChange[] = [];
  for (const line of markdown.split("\n")) {
    const m = /^\s*[-*]\s+\*\*([\d.]+)\*\*,\s*(.+?)(?:\s*\([^)]*\))?:\s+(.+)$/.exec(line);
    if (!m) continue;
    changes.push({ version: m[1]!, when: m[2]!.trim(), text: m[3]!.trim() });
  }
  return changes;
}

/** "versions/LOKI-PRD.v5.9-2332.md" → "5.9"; a name without one stays as it is. */
export function versionOfFile(file: string): string {
  const name = file.replace(/^.*\//, "").replace(/\.md$/i, "");
  return /(?:^|[.\-_])v(\d+(?:\.\d+)*)/i.exec(name)?.[1] ?? name;
}

/** Compares "5.9" and "5.10" as numbers, part by part. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The newest PRD version a build's status list says it has read, or null
 * when it names none. Read from the list's own words ("5.9 (23:32)",
 * "version 5.9"), so it is the build's claim.
 */
export function versionReadByBuild(statusList: string, known: readonly string[]): string | null {
  const read = known.filter((v) =>
    // Not part of a longer number, and not an item's ID ("R5.9").
    new RegExp(`(?<![\\w.])v?${v.replace(/\./g, "\\.")}(?![\\d.]\\d)`).test(statusList),
  );
  return read.sort(compareVersions).at(-1) ?? null;
}

/**
 * What the page says about the build and the PRD's version: caught up, or
 * which versions it has not read yet. Null when there is nothing to compare.
 */
export function buildVersionLine(input: {
  current: string | null;
  changes: readonly PrdChange[];
  statusList: string | null;
}): { caughtUp: boolean; text: string } | null {
  if (!input.current || input.statusList === null) return null;
  const known = [...new Set([input.current, ...input.changes.map((c) => c.version)])];
  const read = versionReadByBuild(input.statusList, known);
  if (!read) {
    return {
      caughtUp: false,
      text: `The build's own list does not say which PRD version it has read. The PRD is at ${input.current}.`,
    };
  }
  if (compareVersions(read, input.current) >= 0) {
    return { caughtUp: true, text: `The build's own list says it has read version ${read}.` };
  }
  const missed = input.changes
    .filter((c) => compareVersions(c.version, read) > 0)
    .map((c) => c.version)
    .sort(compareVersions);
  return {
    caughtUp: false,
    text: `The PRD changed after the build last read it: the build's list says ${read}, the PRD is at ${input.current}${
      missed.length > 0 ? ` (not yet read: ${missed.join(", ")})` : ""
    }.`,
  };
}
