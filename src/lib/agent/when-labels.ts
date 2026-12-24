/**
 * Times of day for a fact, on the reader's own clock. Apart from fact-utils
 * because that file is also read in the browser, and the reader's zone is
 * carried by a server-only store (viewer-zone).
 */
import { viewerZone } from "@/lib/agent/viewer-zone";

/** "04:20" on the reader's own clock. */
export function clockLabel(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: viewerZone(),
  }).format(new Date(ms));
}

/**
 * Date AND clock, to the minute, on the reader's own clock ("24 Dec 2026
 * 04:20") — for records where "when" is the point (a run that started 40
 * minutes ago, feedback filed at 07:33). The calendar-day label above throws
 * that away, and "most recent" questions are answered by exactly the part it
 * throws away.
 */
export function timeLabel(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return null;
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: viewerZone(),
  }).format(date);
  return `${day} ${clockLabel(date.getTime())}`;
}
