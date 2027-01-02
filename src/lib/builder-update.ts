/**
 * Is the cloud builder due an update, and does new work wait for it? Server
 * only: what is newest is read from the published manifest.
 */
import { latestDesktopRelease, latestDesktopVersion } from "@/lib/desktop-latest";
import { holdWindowOpen } from "@/lib/runner-update-hold";

/** "box-0.8.44" → "0.8.44"; a bare word ("box", "dev") has no number. */
function versionNumber(version: string | null | undefined): number[] | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(version ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * The cloud builder runs code older than the newest published release
 * (lib/desktop-latest). It restarts only
 * when none of its agents is working (scripts/hetzner/drain-and-restart-
 * runner.sh), and meanwhile holds new work (lib/runner-update-hold) so that
 * moment comes. Until it does, what it streams — a session's model, a job's
 * live step — may lack what this app expects, and the person deserves to be
 * told why rather than shown "not known yet".
 */
export function builderBehind(
  reported: string | null | undefined,
  current: string | null | undefined = latestDesktopVersion(),
): boolean {
  const have = versionNumber(reported);
  const want = versionNumber(current);
  if (!have || !want) return false;
  for (let i = 0; i < 3; i++) {
    if (have[i]! < want[i]!) return true;
    if (have[i]! > want[i]!) return false;
  }
  return false;
}

/**
 * Is new work being held for this builder's update right now? Behind the
 * newest published release, and that is recent enough that its restart may
 * still land (lib/runner-update-hold). One answer for the commands
 * route that holds, the dispatch answer and the run track that say so.
 */
export function builderHoldsNewWork(
  reported: string | null | undefined,
  now: number = Date.now(),
): boolean {
  const latest = latestDesktopRelease();
  return builderBehind(reported, latest.version) && holdWindowOpen(latest.date, now);
}

/** One quiet clause for the builder line, or null when it is current. */
export function builderUpdateNote(cloudVersion: string | null | undefined): string | null {
  return builderBehind(cloudVersion) ? "An update installs when current work finishes" : null;
}
