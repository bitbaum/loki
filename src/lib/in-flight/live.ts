/**
 * What a project's site says it is running — the only evidence that a merge
 * is LIVE (a green deploy run is a wrapper around that fact, not the fact).
 *
 * Asked in order of how specific the answer is:
 *   1. /.well-known/fleet-release.json — the published receipt
 *      (feedback/served-release.ts), names the repository and the full sha;
 *   2. /api/health → `commit` | `sha` | `version.commit` — what most apps
 *      already expose; a short sha is fine, the model matches prefixes.
 * A GitHub production deployment (github.ts) is the fallback the caller
 * uses when the site says nothing. Each probe is one small public GET under
 * the shared SSRF guard (fetchSiteJson), only for projects that HAVE a live
 * URL, only when someone is looking.
 */
import { fetchServedRelease, fetchSiteJson } from "@/lib/feedback/served-release";
import type { LiveVersion } from "./model";

const HEALTH_PATH = "/api/health";
const SHA = /^[0-9a-f]{7,40}$/i;

/** Pure: a health body → the commit it names, or null. */
export function commitFromHealth(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const nested =
    b.version && typeof b.version === "object" ? (b.version as Record<string, unknown>) : {};
  for (const v of [b.commit, b.sha, b.gitSha, b.revision, b.build, nested.commit, nested.sha]) {
    if (typeof v === "string" && SHA.test(v.trim())) return v.trim().toLowerCase();
  }
  return null;
}

export async function readLiveVersion(liveUrl: string, repo: string): Promise<LiveVersion | null> {
  const checkedAt = new Date().toISOString();
  const receipt = await fetchServedRelease(liveUrl);
  if (receipt && receipt.repo.toLowerCase() === repo.toLowerCase()) {
    return { sha: receipt.commit, source: "site", url: liveUrl, checkedAt };
  }
  const health = await fetchSiteJson(liveUrl, HEALTH_PATH);
  const sha = health ? commitFromHealth(health.body) : null;
  return sha ? { sha, source: "site", url: liveUrl, checkedAt } : null;
}
