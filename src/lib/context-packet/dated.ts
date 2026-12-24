/**
 * Dated context (redesign PRD R21.1): every part of what an AI tool is told
 * about a project says when it was changed and, when known, when someone
 * confirmed it is still true. A part neither changed nor reviewed for a set
 * time is marked "may be stale", so an old line cannot pass for a current
 * one. Nothing is removed: the reader decides, with the dates in front of it.
 *
 * Pure. The dossier (db/queries/project-dossier) and the profile page use
 * the same functions, so a person and an AI tool read the same mark.
 */

/** Not changed or reviewed for this long: "may be stale" (proposal; the owner sets it). */
export const STALE_AFTER_DAYS = 30;

const DAY = 24 * 3_600_000;

export type Dated = {
  /** When its text last changed, ISO. Null when not known. */
  changedAt: string | null;
  /** When it was last confirmed still true without a change, ISO. */
  reviewedAt: string | null;
};

const ms = (iso: string | null): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/** The newer of changed and reviewed: when it was last known to be true. */
export function lastConfirmedAt(d: Dated): number | null {
  const changed = ms(d.changedAt);
  const reviewed = ms(d.reviewedAt);
  if (changed === null) return reviewed;
  if (reviewed === null) return changed;
  return Math.max(changed, reviewed);
}

/** Undated counts as stale: a line with no date cannot vouch for itself. */
export function mayBeStale(d: Dated, now: number, afterDays = STALE_AFTER_DAYS): boolean {
  const confirmed = lastConfirmedAt(d);
  return confirmed === null || now - confirmed > afterDays * DAY;
}

/** "27 Jun 2026, 14:02", on the clock of the person it is for. */
export function dateWords(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

/**
 * The dates of one part, as the words that follow it:
 * "changed 27 Jun 2026, 14:02; reviewed 10 Dec 2026, 23:40" and, when it
 * applies, "may be stale". A part with no date says so.
 */
export function datedNote(
  d: Dated,
  now: number,
  timeZone: string,
  afterDays = STALE_AFTER_DAYS,
): string {
  const parts: string[] = [];
  if (ms(d.changedAt) !== null) parts.push(`changed ${dateWords(d.changedAt!, timeZone)}`);
  if (ms(d.reviewedAt) !== null && (ms(d.reviewedAt) ?? 0) > (ms(d.changedAt) ?? 0))
    parts.push(`reviewed ${dateWords(d.reviewedAt!, timeZone)}`);
  if (parts.length === 0) parts.push("not dated");
  if (mayBeStale(d, now, afterDays)) parts.push("may be stale");
  return parts.join("; ");
}

/** One line of a packet with its dates: "- Stack: Next.js (changed …; may be stale)". */
export function datedLine(
  label: string,
  value: string,
  d: Dated,
  now: number,
  timeZone: string,
  afterDays = STALE_AFTER_DAYS,
): string {
  return `- ${label}: ${value} (${datedNote(d, now, timeZone, afterDays)})`;
}

/**
 * What an AI tool is told once, above dated lines, so the marks are acted on:
 * the newer source wins (PRD R21.1, "Newer wins").
 */
export const DATED_CONTEXT_RULE =
  "Each line below says when it was changed and, where known, reviewed. A line marked “may be stale” has not been confirmed for a long time: check it against the code and newer sources before relying on it. Where a newer dated source (a PRD, a merged change, a newer handoff, the owner's latest words) disagrees with an older line, follow the newer source.";
