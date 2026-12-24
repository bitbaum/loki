/**
 * Which GitHub token writes to the fleet's organisation.
 *
 * Repositories are created in the org, never on a personal account. The
 * person's OAuth token cannot always do that: an org with OAuth-app access
 * restrictions refuses third-party apps until an owner approves them, and
 * that refusal (HTTP 403, "OAuth App access restrictions") is what stopped
 * every kickoff at "Creating the repository" on 2026-09-11.
 *
 * So org writes use a server-held token when one is configured
 * (`GITHUB_ORG_TOKEN`: an org admin's token with `repo` + `workflow` — the same
 * identity the box's site factory already creates repos with), and fall back
 * to the person's token otherwise. Identity-scoped reads (which repos does
 * this person have, who are they) keep using the person's token.
 *
 * WHO MAY USE IT. Two cases, and they are different questions:
 *
 * 1. CODE LOKI KEEPS. A person with an idea must not be sent to GitHub to
 *    open an account before an agent can write a line — that was the gate
 *    "Connect GitHub and the build carries on" put in front of every account
 *    but the founder's (2026-10-11). So creating a repository, seeding it and
 *    acting on one Loki created (custody "loki" on the project) uses the org
 *    token for EVERY signed-in account. Loki keeps the code; the person can
 *    take it to their own GitHub whenever they want (handover).
 * 2. EVERYTHING ELSE IN THE ORG. The token can archive and rewire any
 *    repository in the organisation, so on a repository Loki did NOT create
 *    it is offered only to accounts entitled to fleet-owned infrastructure
 *    (`isFleetInfrastructureAllowed` — founder or allowlist, the boundary the
 *    shared cloud builder draws). Everyone else gets their own token and, if
 *    their org refuses it, an honest 403. A server-held admin credential that
 *    any account could point at any org repository is a privilege escalation
 *    waiting for the first external user — and the custody column is what
 *    keeps case 1 from becoming that.
 */
export function getOrgGithubToken(): string | null {
  const token = process.env.GITHUB_ORG_TOKEN?.trim();
  return token ? token : null;
}

/** Pure: the token an org-scoped write should use. Exported for the test. */
export function pickRepoWriteToken(
  orgToken: string | null,
  userToken: string | null,
): { token: string; source: "org" | "user" } | null {
  if (orgToken) return { token: orgToken, source: "org" };
  if (userToken) return { token: userToken, source: "user" };
  return null;
}

export type RepoWriteScope = {
  /**
   * The write concerns code Loki keeps: creating a repository for a project
   * that has none, or acting on one whose custody is "loki". The caller
   * derives this from the project row (`lokiKeepsRepo`), never from the
   * request.
   */
  lokiKept?: boolean;
};

/**
 * Pure: may the server's org token serve this write? Exported for the test.
 * Entitled accounts may always; anyone may for code Loki keeps.
 */
export function mayUseOrgToken(entitled: boolean, scope: RepoWriteScope = {}): boolean {
  return entitled || scope.lokiKept === true;
}

/**
 * May the org token act on THIS repository for the person who owns the row?
 *
 * The strict question, for every write or read on a repository that already
 * exists. Custody is recorded on the project row, and an address can also
 * stand on the entity or in a run's own words: the row's custody speaks only
 * for the repository the row itself links. No address, no row, or another
 * repository is a no, never a "not created yet".
 */
export function lokiKeepsRepo(
  repoUrl: string | null | undefined,
  row: { gitUrl?: string | null; codeCustody?: string | null } | null | undefined,
): boolean {
  if (row?.codeCustody !== "loki") return false;
  const asked = parseGithubRepo(repoUrl);
  const kept = parseGithubRepo(row.gitUrl);
  return !!asked && !!kept && asked.slug.toLowerCase() === kept.slug.toLowerCase();
}

/**
 * The token for creating, seeding, wiring or deleting a repo in the org.
 * Null when neither a server token nor a linked GitHub account exists.
 */
export async function getRepoWriteToken(
  userId: string,
  scope: RepoWriteScope = {},
): Promise<{ token: string; source: "org" | "user" } | null> {
  const [{ getGithubToken }, { isFleetInfrastructureAllowed }] = await Promise.all([
    import("@/lib/github-token"),
    import("@/lib/execution-access"),
  ]);
  const [userToken, entitled] = await Promise.all([
    getGithubToken(userId),
    isFleetInfrastructureAllowed(userId),
  ]);
  return pickRepoWriteToken(
    mayUseOrgToken(entitled, scope) ? getOrgGithubToken() : null,
    userToken,
  );
}

import { parseGithubRepo } from "@/lib/github-repo-ref";
import type { OrgTokenHealth } from "@/lib/github-org-token-words";
export { orgTokenHealthWords, type OrgTokenHealth } from "@/lib/github-org-token-words";

/** How long one answer stands. A settings page must not cost a GitHub call per view. */
export const ORG_TOKEN_CHECK_TTL_MS = 10 * 60_000;

let orgTokenCache: { at: number; health: OrgTokenHealth } | null = null;

/** Test seam: forget the cached answer. */
export function resetOrgTokenHealthCache(): void {
  orgTokenCache = null;
}

/**
 * Does `GITHUB_ORG_TOKEN` still work? Coding sessions push with it, so a
 * refused one stops every push while nothing said so (2026-12-13). Modelled
 * on githubTokenWorks: GET /user with a 5 s timeout; only 401/403 mean the
 * credential is refused; a network error or a 5xx is unknown, never dead.
 * The answer is cached for ten minutes. The token itself is never returned.
 */
export async function githubOrgTokenWorks(
  opts: { fetchImpl?: typeof fetch; now?: number; token?: string | null } = {},
): Promise<OrgTokenHealth> {
  const token = opts.token !== undefined ? opts.token : getOrgGithubToken();
  if (!token) return { state: "not-set" };
  const now = opts.now ?? Date.now();
  if (orgTokenCache && now - orgTokenCache.at < ORG_TOKEN_CHECK_TTL_MS) return orgTokenCache.health;
  const checkedAt = new Date(now).toISOString();
  const doFetch = opts.fetchImpl ?? fetch;
  let health: OrgTokenHealth;
  try {
    const { GITHUB_API_BASE } = await import("@/lib/github-api");
    const res = await doFetch(`${GITHUB_API_BASE}/user`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 401 || res.status === 403) {
      const prev = orgTokenCache?.health;
      health = {
        state: "refused",
        status: res.status,
        checkedAt,
        refusedAt: prev?.state === "refused" ? prev.refusedAt : checkedAt,
      };
    } else if (res.ok) {
      health = { state: "works", checkedAt };
    } else {
      // A 5xx or a rate limit is GitHub having a moment: unknown, not dead.
      health = { state: "unknown", checkedAt };
    }
  } catch {
    health = { state: "unknown", checkedAt };
  }
  orgTokenCache = { at: now, health };
  return health;
}
