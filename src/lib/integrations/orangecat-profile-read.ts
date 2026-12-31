/**
 * Reading the two things outside Loki that the OrangeCat comparison needs:
 * the page as OrangeCat's public API answers for it, and whether a
 * repository is one anyone may read.
 *
 * Both are asked without a key, on purpose. What a signed-out reader gets is
 * exactly the question "does this page exist and is it public", and a
 * repository that answers a signed-out request is one a stranger can open
 * from the page. Asking with the owner's token would answer for THEM, and
 * Loki would then name as public something only they can see.
 *
 * "Could not be asked" is kept apart from "is not there", as in
 * register/orangecat.ts: a slow minute over there must never read as a page
 * that was deleted.
 *
 * No database. scripts/test/orangecat-profile.ts drives it with a fake fetch.
 */

import { ORANGECAT_API_ORIGIN } from "@/config/orangecat";
import { orangeCatProfileFrom, type OrangeCatProfile } from "./orangecat-profile";

const ASK_TIMEOUT_MS = 6000;
/** Long enough that one page view asks once, short enough that an edit over there is seen. */
const PROFILE_TTL_MS = 30 * 1000;
const REPO_TTL_MS = 10 * 60 * 1000;

export type ProfileRead =
  | { found: true; profile: OrangeCatProfile }
  /** `gone`: OrangeCat answered that no public page has this address. */
  | { found: false; why: "gone" | "unreachable" };

const profiles = new Map<string, { at: number; read: ProfileRead }>();
const repos = new Map<string, { at: number; open: boolean }>();

/** Between tests: the module-level memory would otherwise leak across them. */
export function forgetOrangeCatReads(): void {
  profiles.clear();
  repos.clear();
}

/**
 * What a page says after Loki changed it, for the half minute that follows.
 * The sending step read the page just BEFORE it wrote, and without this the
 * very next look would hold that older answer against the project and ask the
 * owner about the fields they sent a second ago.
 */
export function rememberOrangeCatProfile(profile: OrangeCatProfile, now = Date.now()): void {
  profiles.set(profile.id, { at: now, read: { found: true, profile } });
}

/**
 * The public page of one OrangeCat project. `fresh` asks again whatever was
 * read a moment ago: the sending step compares against what the page says NOW.
 */
export async function readOrangeCatProfile(
  id: string,
  opts: { fresh?: boolean; fetcher?: typeof fetch; now?: number } = {},
): Promise<ProfileRead> {
  const fetcher = opts.fetcher ?? fetch;
  const now = opts.now ?? Date.now();
  const hit = profiles.get(id);
  if (hit && !opts.fresh && now - hit.at < PROFILE_TTL_MS) return hit.read;

  let read: ProfileRead = { found: false, why: "unreachable" };
  try {
    const res = await fetcher(`${ORANGECAT_API_ORIGIN}/api/v1/projects/${encodeURIComponent(id)}`, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    if (res.status === 404) {
      read = { found: false, why: "gone" };
    } else if (res.ok) {
      const body = (await res.json().catch(() => null)) as { data?: unknown } | null;
      const profile = orangeCatProfileFrom(body?.data);
      // An answer Loki cannot read is not "gone": the page may well be there.
      if (profile && profile.id === id.toLowerCase()) read = { found: true, profile };
    }
  } catch {
    // unreachable, as set above
  }
  // What could not be asked is not remembered: the next look asks again.
  if (read.found || read.why === "gone") profiles.set(id, { at: now, read });
  return read;
}

/**
 * Whether anyone may read a GitHub repository: true, false, or null when
 * GitHub could not be asked. `repoPath` is "owner/name".
 */
export async function githubRepoIsPublic(
  repoPath: string,
  opts: { fetcher?: typeof fetch; now?: number } = {},
): Promise<boolean | null> {
  const fetcher = opts.fetcher ?? fetch;
  const now = opts.now ?? Date.now();
  const hit = repos.get(repoPath);
  if (hit && now - hit.at < REPO_TTL_MS) return hit.open;
  try {
    const res = await fetcher(`https://github.com/${repoPath}`, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    if (res.ok || res.status === 404) {
      repos.set(repoPath, { at: now, open: res.ok });
      return res.ok;
    }
    return null;
  } catch {
    return null;
  }
}
