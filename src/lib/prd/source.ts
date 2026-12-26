/**
 * Where a repository's plan and its evidence are read. The source mirror holds
 * our own public repositories and answers anyone (mirror.ts). A repository it
 * does not hold, or cannot answer for just now, is read from GitHub as the
 * person asking: that is every repository of a person outside this
 * organisation, and until 26 Dec 2026 those could show no plan at all.
 *
 * What a person's own GitHub access opened is kept for that person only: any
 * account can name any repository, and a cache shared by name would hand one
 * person's private plan to the next (`scope`).
 */
import { GITHUB_API_BASE } from "@/lib/github-api";
import { SOURCE_GITHUB, SOURCE_GITHUB_RAW, SOURCE_MIRROR } from "@/lib/register/repo-records";

const MIRROR_API = `${SOURCE_MIRROR}/api/v1/repos/`;
const ASK_TIMEOUT_MS = 8_000;
const KNOWN_MS = 5 * 60_000;
const KNOWN_MAX = 500;

export type PlanSource = {
  fetcher: typeof fetch;
  /** Part of every cache key: empty, or whose access it was read with. */
  scope: string;
  /** A mirror's page or picture as an address that opens where this was read. */
  link: (url: string) => string;
};

/** A request to the mirror, as the same request to GitHub. Pure. */
export function onGitHub(url: string): { url: string; raw: boolean } {
  if (!url.startsWith(MIRROR_API)) {
    const [, repo, rest] = /^([^/]+\/[^/]+)\/raw\/branch\/(.+)$/.exec(
      url.slice(SOURCE_MIRROR.length + 1),
    ) ?? [null, "", ""];
    return { url: `${SOURCE_GITHUB_RAW}/${repo}/${rest}`, raw: true };
  }
  const asked = new URL(url);
  let path = asked.pathname.slice(new URL(MIRROR_API).pathname.length);
  const raw = /^[^/]+\/[^/]+\/raw\//.test(path);
  if (raw) path = path.replace(/^([^/]+\/[^/]+)\/raw\//, "$1/contents/");
  const query = asked.searchParams;
  const limit = query.get("limit");
  if (limit) query.set("per_page", limit);
  for (const own of ["limit", "stat", "verification", "files"]) query.delete(own);
  const rest = query.toString();
  return { url: `${GITHUB_API_BASE}/repos/${path}${rest ? `?${rest}` : ""}`, raw };
}

/** A mirror's page or picture as GitHub's. Pure. */
export function linkOnGitHub(url: string): string {
  if (!url.startsWith(`${SOURCE_MIRROR}/`)) return url;
  const path = url.slice(SOURCE_MIRROR.length + 1);
  const page = /^([^/]+\/[^/]+)\/src\/branch\/(.+)$/.exec(path);
  if (page) return `${SOURCE_GITHUB}/${page[1]}/tree/${page[2]}`;
  return onGitHub(url).url;
}

const askWith = (raw: boolean, token: string | null) => ({
  accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
  "user-agent": "loki",
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

/** What was found out about a repository, for one person: never the plan itself. */
type Verdict = { at: number; on: "mirror" | "github"; scope: string; token: string | null };
const known = new Map<string, Verdict>();
export const clearSources = (): void => known.clear();

/** The account's own GitHub access; an account without one still reads public repositories. */
async function ownToken(viewerId: string): Promise<string | null> {
  const { getGithubToken } = await import("@/lib/github-token");
  return getGithubToken(viewerId);
}

async function look(
  repoPath: string,
  viewerId: string | null | undefined,
  fetcher: typeof fetch,
  tokenOf: (viewerId: string) => Promise<string | null>,
): Promise<Omit<Verdict, "at"> | null> {
  const ask = (url: string, headers: Record<string, string>) =>
    fetcher(url, { headers, signal: AbortSignal.timeout(ASK_TIMEOUT_MS) }).catch(() => null);
  const held = await ask(`${MIRROR_API}${repoPath}`, { accept: "application/json" });
  if (held?.ok) return { on: "mirror", scope: "", token: null };
  // Not held there, or no answer from it just now.
  const token = viewerId ? await tokenOf(viewerId).catch(() => null) : null;
  const repo = await ask(`${GITHUB_API_BASE}/repos/${repoPath}`, askWith(false, token));
  if (!repo?.ok) return null;
  const said = (await repo.json().catch(() => null)) as { private?: boolean } | null;
  // Shared only when GitHub says anyone may read it.
  const scope = said?.private === false ? "" : `@${viewerId ?? "nobody"}/`;
  return { on: "github", scope, token };
}

export async function sourceOf(
  repoPath: string,
  viewerId: string | null | undefined,
  fetcher: typeof fetch,
  tokenOf: (viewerId: string) => Promise<string | null> = ownToken,
): Promise<PlanSource> {
  const key = `${viewerId ?? ""}|${repoPath}`;
  let verdict = known.get(key);
  if (!verdict || Date.now() - verdict.at >= KNOWN_MS) {
    const found = await look(repoPath, viewerId, fetcher, tokenOf);
    // Neither answered: asked again next time, and the page says it could not read.
    if (!found) return { fetcher, scope: "", link: (url) => url };
    verdict = { at: Date.now(), ...found };
    if (known.size >= KNOWN_MAX) known.clear();
    known.set(key, verdict);
  }
  const { on, scope, token } = verdict;
  if (on === "mirror") return { fetcher, scope, link: (url) => url };
  return {
    scope,
    link: linkOnGitHub,
    fetcher: ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith(`${SOURCE_MIRROR}/`)) return fetcher(input, init);
      const there = onGitHub(url);
      return fetcher(there.url, { ...init, headers: askWith(there.raw, token) });
    }) as typeof fetch,
  };
}
