/**
 * What the project page shows for a data site: its state and its history.
 * Its own module so the client panel and the query share one type without
 * the panel importing the database layer.
 */
import type { SiteState } from "@/db/schema/sites";

export type DataSiteSummary = {
  id: string;
  slug: string;
  state: SiteState;
  publishedN: number | null;
  previewN: number | null;
  /** The latest version still says only that it is being written. */
  unwritten?: boolean;
  versions: Array<{ n: number; note: string | null; createdAt: string }>;
};

/** What the owner should be told, in one line, from the two pointers and the state. */
export function siteStatusLine(site: DataSiteSummary): string {
  if (site.state === "deleted") return "This site was deleted. Its versions are kept.";
  if (site.unwritten && site.publishedN === null)
    return "Nothing is written on this site yet, so there is nothing to publish.";
  if (site.publishedN === null) return "Not published yet — only you can see the preview.";
  if (site.state === "offline")
    return `Offline. Version ${site.publishedN} comes back when you put it online.`;
  if (site.state === "preview")
    return `Not public right now. Version ${site.publishedN} was the last one published.`;
  if (site.previewN !== null && site.previewN !== site.publishedN) {
    return `Version ${site.publishedN} is public. The preview shows version ${site.previewN}, not published yet.`;
  }
  return `Version ${site.publishedN} is public, and it is the latest.`;
}

/** The version Undo goes back to: the newest one older than what is public. */
export function undoTarget(site: DataSiteSummary): number | null {
  if (site.publishedN === null) return null;
  const older = site.versions.map((v) => v.n).filter((n) => n < site.publishedN!);
  return older.length ? Math.max(...older) : null;
}
