import { and, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db } from "@/db";
import { accounts } from "@/db/schema";
import { GITHUB_API_BASE } from "@/lib/github-api";
import { isOperatorId } from "@/lib/auth/operator";

/** The OAuth access token of the user's linked GitHub account, or null. */
async function readLinkedGithubToken(userId: string): Promise<string | null> {
  const row = await db.query.accounts.findFirst({
    where: and(eq(accounts.userId, userId), eq(accounts.provider, "github")),
    columns: { access_token: true },
  });
  return row?.access_token ?? null;
}

/** What getGithubToken reads and asks, injectable so the tests need no database or network. */
export type GithubTokenDeps = {
  readLinked?: (userId: string) => Promise<string | null>;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: number;
};

/**
 * Which GitHub token Loki acts with for this account:
 * - `user`: the account's own linked token;
 * - `org-fallback`: the server's GITHUB_ORG_TOKEN, for the operator only, when
 *   their own link is missing or GitHub refused it;
 * - `reconnect`: no usable token, so the person reconnects GitHub in Settings.
 *   Every account but the operator's gets this instead of the org token.
 */
export type GithubTokenState =
  { token: string; source: "user" | "org-fallback" } | { token: null; source: "reconnect" };

/** How long a verdict on a token stands, so a dead token is not retried on every call. */
export const GITHUB_TOKEN_VERDICT_TTL_MS = 10 * 60_000;

// Keyed by user and a hash of the token, never the token itself.
const verdicts = new Map<string, { refused: boolean; at: number }>();
let lastFallbackLogAt = 0;

const verdictKey = (userId: string, token: string) =>
  `${userId}:${createHash("sha256").update(token).digest("hex").slice(0, 16)}`;

/** Test seam: forget every cached verdict. */
export function resetGithubTokenVerdicts(): void {
  verdicts.clear();
  lastFallbackLogAt = 0;
}

function cachedVerdict(userId: string, token: string, now: number): boolean | null {
  const v = verdicts.get(verdictKey(userId, token));
  return v && now - v.at < GITHUB_TOKEN_VERDICT_TTL_MS ? v.refused : null;
}

function rememberVerdict(userId: string, token: string, refused: boolean, now: number): void {
  verdicts.set(verdictKey(userId, token), { refused, at: now });
}

/**
 * Ask GitHub about one token: "refused" only on 401/403. Anything else (a 5xx,
 * a rate limit, a network error) is GitHub having a moment, not evidence the
 * link is dead: reporting "reconnect" on a blip would train the operator to
 * ignore it.
 */
async function askGithub(
  token: string,
  fetchImpl: typeof fetch,
): Promise<"works" | "refused" | "unknown"> {
  try {
    const res = await fetchImpl(`${GITHUB_API_BASE}/user`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 401 || res.status === 403) return "refused";
    return res.ok ? "works" : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * The token Loki acts with for this account, and where it came from.
 *
 * 2026-12-13 15:40: the operator's linked GitHub token was revoked, and every
 * GitHub feature of Loki (repo picker, recent commits, enrich, the
 * check-project-repos cron) lost its token at once. For the operator only
 * (isOperatorId, the one operator check), a missing link or one GitHub refused
 * falls back to the server's GITHUB_ORG_TOKEN. Every other account gets
 * `reconnect`: the org token can rewire any repository in the organisation,
 * so it is never handed to an account because its own link broke.
 *
 * A linked token GitHub refused is remembered for ten minutes (by hash), so a
 * dead token is not retried on every call. For the operator the link is
 * checked when no verdict is cached; for anyone else a verdict comes from
 * githubTokenWorks (Settings) and no extra call is made. The token is never
 * logged or returned anywhere but here.
 */
export async function getGithubTokenState(
  userId: string,
  deps: GithubTokenDeps = {},
): Promise<GithubTokenState> {
  const now = deps.now ?? Date.now();
  const env = deps.env ?? process.env;
  const linked = await (deps.readLinked ?? readLinkedGithubToken)(userId);
  const operator = isOperatorId(userId, env);

  if (linked) {
    let refused = cachedVerdict(userId, linked, now);
    if (refused === null && operator) {
      // "unknown" (GitHub down) is remembered as usable too: an outage must
      // not cost every call a five-second wait, nor switch to the fallback.
      refused = (await askGithub(linked, deps.fetchImpl ?? fetch)) === "refused";
      rememberVerdict(userId, linked, refused, now);
    }
    if (!refused) return { token: linked, source: "user" };
  }

  if (operator) {
    const org = env.GITHUB_ORG_TOKEN?.trim();
    if (org) {
      if (now - lastFallbackLogAt >= GITHUB_TOKEN_VERDICT_TTL_MS) {
        lastFallbackLogAt = now;
        console.info("[github-token] owner fallback to org token used");
      }
      return { token: org, source: "org-fallback" };
    }
  }
  return { token: null, source: "reconnect" };
}

/**
 * The GitHub token Loki acts with for this account, or null when the person
 * must reconnect GitHub (getGithubTokenState). Extracted after the same query
 * appeared in three routes (github/repos, bulk-from-github, create-with-github)
 * — rule of three.
 */
export async function getGithubToken(
  userId: string,
  deps: GithubTokenDeps = {},
): Promise<string | null> {
  return (await getGithubTokenState(userId, deps)).token;
}

/**
 * Does the account's OWN linked GitHub token still work?
 *
 * ASK, don't assume — the same rule `getOrangeCatLink` follows, for the same
 * reason. A row in `accounts` proves somebody once connected GitHub; it says
 * nothing about whether the token still works. GitHub tokens do not expire on
 * a clock, so `expires_at` is null and there is no refresh flow: the only way
 * to know is to ask.
 *
 * This matters because the GitHub link is NOT sign-in only, which the settings
 * page used to claim. It carries `repo` scope — full read/write on private
 * repositories — and Loki acts through it in six places: /api/github/repos,
 * projects/[id]/enrich, bulk-from-github, project-dossier, github-org-token
 * and reap-evidence. If the token is revoked, all six break silently while the
 * page shows "Connected" in green. That is the five-silent-days failure the
 * OrangeCat check was written to end, and GitHub was left out of it.
 *
 * It asks about the linked token only, never the operator's org fallback: a
 * revoked link still reads "Needs reconnecting" in Settings while Loki's
 * features carry on with the fallback. A refusal is remembered (by hash), so
 * getGithubToken stops using that token for ten minutes.
 *
 * `/user` is the cheapest authenticated call GitHub offers and costs one
 * request against a 5000/hour budget.
 */
export async function githubTokenWorks(
  userId: string,
  deps: GithubTokenDeps = {},
): Promise<boolean> {
  const now = deps.now ?? Date.now();
  const token = await (deps.readLinked ?? readLinkedGithubToken)(userId);
  if (!token) return false;
  const answer = await askGithub(token, deps.fetchImpl ?? fetch);
  if (answer !== "unknown") rememberVerdict(userId, token, answer === "refused", now);
  // Network error, timeout or a 5xx: unknown, not broken. Same reasoning.
  return answer !== "refused";
}
