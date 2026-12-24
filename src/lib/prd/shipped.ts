/**
 * What was merged after a PRD's version was written (R119): the PRD's own list
 * of what is done is typed by hand and falls behind; this is read from the
 * branch production is built from. Pure.
 */
import { landings, pullNumberOf, type BranchCommit } from "./mirror";

export type ShippedMerge = {
  title: string;
  number: number | null;
  url: string | null;
  /** ISO. */
  at: string;
  /** In the production build? Null when it cannot be said. */
  live: boolean | null;
};
export type ShippedSince = {
  /** The moment it is counted from, ISO. */
  since: string;
  merges: ShippedMerge[];
  /** All of them, also those past what is listed. */
  total: number;
  live: number;
};

const LISTED = 30;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const DAY_MS = 24 * 3_600_000;

/** A wall-clock time in a zone, as a moment. */
function inZone(y: number, mo: number, d: number, h: number, mi: number, zone: string): number {
  const wall = Date.UTC(y, mo, d, h, mi);
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    }).formatToParts(new Date(wall));
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const shown = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
    return wall - (shown - wall);
  } catch {
    return wall;
  }
}

/** Does the version line say a time of day? */
export const statesTime = (versionDate: string | null): boolean =>
  /\b\d{1,2}:\d{2}\b/.test(versionDate ?? "");

/**
 * When a version was written. The line's own date and time; a line without a
 * time is taken at the file's last change when that is close, else at the end
 * of its day, so that a merge of the same morning is not called newer.
 */
export function versionMoment(versionDate: string | null, fileChangedAt: string | null) {
  const changed = fileChangedAt ? Date.parse(fileChangedAt) : NaN;
  const m = /\b(\d{1,2})\.?\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/.exec(versionDate ?? "");
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1;
  if (!m || month < 0) return Number.isFinite(changed) ? new Date(changed).toISOString() : null;
  const zone = /\b([A-Z][A-Za-z]+\/[A-Za-z_]+)\b/.exec(versionDate!)?.[1] ?? "UTC";
  const time = /\b(\d{1,2}):(\d{2})\b/.exec(versionDate!);
  const at = (h: number, mi: number) => inZone(Number(m[3]), month, Number(m[1]), h, mi, zone);
  if (time) return new Date(at(Number(time[1]), Number(time[2]))).toISOString();
  const start = at(0, 0);
  const close = changed >= start && changed < start + 2 * DAY_MS;
  return new Date(close ? changed : at(23, 59)).toISOString();
}

/** "feat(prd): [R47] a thing (#12)" → "[R47] a thing". */
const plainTitle = (title: string) =>
  title
    .replace(/\s*\(#\d+\)\s*$/, "")
    .replace(/^[a-z]+(?:\([^)]*\))?!?:\s*/, "")
    .replace(/^./, (letter) => letter.toUpperCase());

export function shippedSince(
  commits: readonly BranchCommit[],
  since: string | null,
  isLive: (commit: string) => boolean | null,
): ShippedSince | null {
  if (!since) return null;
  const from = Date.parse(since);
  const newer = commits.filter((c) => c.date && Date.parse(c.date) > from);
  if (newer.length === 0) return null;
  // What came in with a merge of several is part of that merge, not one more.
  const landed = landings(commits);
  const merges = newer
    .filter((c) => !landed.has(c.sha))
    .map((c) => ({
      title: plainTitle(c.title),
      number: pullNumberOf(c.title),
      url: c.url,
      at: new Date(c.date!).toISOString(),
      live: isLive(c.sha),
    }));
  return {
    since,
    merges: merges.slice(0, LISTED),
    total: merges.length,
    live: merges.filter((m) => m.live).length,
  };
}
