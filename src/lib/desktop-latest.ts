/**
 * The newest Loki Desktop a person can install. Server only: it reads the
 * download manifest on this host (lib/desktop-releases).
 *
 * Every screen and check that says "latest" asks here. The changelog holds
 * release notes, and its first entry is written before that release is
 * published: read as "latest", it offered people an update that could not be
 * downloaded yet (31 Dec 2026). It stands in only where nothing is published.
 */
import { FLEET_RUNNER_RELEASES } from "@/config/changelog";
import { compareVersions } from "@/lib/prd/changes";
import { desktopReleasesDir, publishedDesktopVersion } from "@/lib/desktop-releases";

export type DesktopRelease = {
  version: string;
  /** When its notes say it came out; null for a release with no notes. */
  date: string | null;
};

/** The releases people can have, newest first: nothing newer than the published one. */
export function publishedDesktopReleases(dir = desktopReleasesDir()): DesktopRelease[] {
  const notes = FLEET_RUNNER_RELEASES.map(({ version, date }) => ({ version, date }));
  const published = publishedDesktopVersion(dir);
  if (!published) return notes;
  const reached = notes.filter((r) => compareVersions(r.version, published) <= 0);
  return reached[0]?.version === published
    ? reached
    : [{ version: published, date: null }, ...reached];
}

export function latestDesktopRelease(dir = desktopReleasesDir()): DesktopRelease {
  return publishedDesktopReleases(dir)[0]!;
}

export function latestDesktopVersion(dir = desktopReleasesDir()): string {
  return latestDesktopRelease(dir).version;
}
