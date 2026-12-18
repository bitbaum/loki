/**
 * The forge half of In flight: every open pull request of a person's
 * repositories, with checks, mergeability and main's recent history, in as
 * FEW requests as GitHub allows.
 *
 * ECONOMICS (the reason this is GraphQL and not REST). The REST shape is one
 * list call per repository, one detail call per PR for mergeability and one
 * status call per PR head — ~130 calls for a 20-repo, 60-PR fleet, every
 * refresh. Here a batch of up to REPOS_PER_QUERY repositories is ONE request
 * (aliased `repository(...)` fields), and each person's requests are paid
 * from that person's own GitHub token, so cost scales with the reader, not
 * with Loki. Nothing here runs unless someone is looking (see collect.ts).
 */
import { createHash } from "node:crypto";
import type { CheckContext, CheckState, LiveVersion, PullRequestInput, RepoInput } from "./model";

export const GITHUB_GRAPHQL = "https://api.github.com/graphql";
/**
 * Small batches, several at once: measured on 69 real repositories
 * (2026-11-21), 3×25 took 13.8 s, 7×10 11.0 s, 12×6 9.1 s — GitHub resolves
 * small queries in parallel faster than one large one. Capped at
 * GRAPHQL_AT_ONCE so a 300-repository account never fires 50 at once.
 */
export const REPOS_PER_QUERY = 6;
const GRAPHQL_AT_ONCE = 6;
const PRS_PER_REPO = 50;
const HISTORY = 30;
/** REST fallback concurrency: repositories at once × status calls at once. */
const REST_REPOS_AT_ONCE = 4;
const REST_STATUSES_AT_ONCE = 8;

export type RepoRef = {
  owner: string;
  name: string;
  projectId: string | null;
  projectName: string;
};

/** Accepts https / ssh / bare "owner/name". GitHub only — other forges return null. */
export function parseGithubRepo(
  gitUrl: string | null | undefined,
): { owner: string; name: string } | null {
  if (!gitUrl) return null;
  const s = gitUrl.trim();
  const m =
    s.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i) ??
    s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  return m ? { owner: m[1], name: m[2] } : null;
}

const SAFE = /^[A-Za-z0-9_.-]+$/;

/** One aliased query for a batch. Owner/name are validated, never interpolated raw. */
export function buildQuery(repos: RepoRef[]): string {
  // The alias keeps the BATCH index (r3 is batch[3]) even when a ref is
  // skipped as unsafe, so the parser can never pair a node with the wrong ref.
  const fields = repos
    .map((r, i) =>
      !SAFE.test(r.owner) || !SAFE.test(r.name)
        ? ""
        : `r${i}: repository(owner: "${r.owner}", name: "${r.name}") {
    nameWithOwner url
    everPullRequests: pullRequests { totalCount }
    defaultBranchRef { name target { ... on Commit {
      oid
      statusCheckRollup { state }
      history(first: ${HISTORY}) { nodes { oid messageHeadline committedDate } }
    } } }
    deployments(last: 3, environments: ["production", "Production", "prod", "live"], orderBy: {field: CREATED_AT, direction: ASC}) {
      nodes { createdAt environment commitOid latestStatus { state environmentUrl } }
    }
    pullRequests(states: OPEN, first: ${PRS_PER_REPO}, orderBy: {field: UPDATED_AT, direction: DESC}) {
      nodes {
        number title url isDraft createdAt updatedAt headRefName mergeable reviewDecision
        author { login }
        commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 15) { nodes {
          __typename
          ... on StatusContext { context state description }
          ... on CheckRun { name status conclusion title }
        } } } } } }
      }
    }
  }`,
    )
    .filter(Boolean);
  return `query InFlight {\n${fields.join("\n")}\n  rateLimit { cost remaining resetAt }\n}`;
}

// ── parsing (pure) ───────────────────────────────────────────────────────────

type Gql = Record<string, unknown>;
const obj = (v: unknown): Gql => (v && typeof v === "object" ? (v as Gql) : {});
const arr = (v: unknown): Gql[] => (Array.isArray(v) ? (v as Gql[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function rollupState(v: unknown): CheckState {
  switch (str(v)) {
    case "SUCCESS":
      return "success";
    case "FAILURE":
    case "ERROR":
      return "failure";
    case "PENDING":
    case "EXPECTED":
      return "pending";
    default:
      return "none";
  }
}

function contextOf(n: Gql): CheckContext | null {
  if (n.__typename === "StatusContext") {
    return {
      name: str(n.context) ?? "status",
      state: rollupState(n.state),
      description: str(n.description),
    };
  }
  if (n.__typename === "CheckRun") {
    const status = str(n.status);
    const conclusion = str(n.conclusion);
    const state: CheckState =
      status !== "COMPLETED"
        ? "pending"
        : conclusion === "SUCCESS" || conclusion === "NEUTRAL" || conclusion === "SKIPPED"
          ? "success"
          : "failure";
    return { name: str(n.name) ?? "check", state, description: str(n.title) };
  }
  return null;
}

export function parsePullRequest(repo: string, n: Gql): PullRequestInput {
  const rollup = obj(obj(obj(arr(obj(n.commits).nodes)[0]).commit).statusCheckRollup);
  const mergeable = str(n.mergeable);
  const review = str(n.reviewDecision);
  return {
    repo,
    number: Number(n.number),
    title: str(n.title) ?? "",
    url: str(n.url) ?? "",
    draft: n.isDraft === true,
    author: str(obj(n.author).login),
    branch: str(n.headRefName) ?? "",
    createdAt: str(n.createdAt) ?? "",
    updatedAt: str(n.updatedAt) ?? "",
    mergeable:
      mergeable === "MERGEABLE" ? "mergeable" : mergeable === "CONFLICTING" ? "conflicting" : null,
    review:
      review === "REVIEW_REQUIRED"
        ? "review_required"
        : review === "CHANGES_REQUESTED"
          ? "changes_requested"
          : review === "APPROVED"
            ? "approved"
            : null,
    checks: rollupState(rollup.state),
    contexts: arr(obj(rollup.contexts).nodes)
      .map(contextOf)
      .filter((c): c is CheckContext => c !== null),
  };
}

/** The newest successful production deployment, if the repository records any. */
export function deploymentLive(nodes: Gql[]): LiveVersion | null {
  for (const d of [...nodes].reverse()) {
    const status = obj(d.latestStatus);
    if (str(status.state) !== "SUCCESS") continue;
    const sha = str(d.commitOid);
    if (!sha) continue;
    return {
      sha,
      source: "deployment",
      url: str(status.environmentUrl),
      checkedAt: str(d.createdAt) ?? new Date().toISOString(),
    };
  }
  return null;
}

/**
 * GraphQL can be BLIND to a repository's pull requests while REST still lists
 * them: GitHub did exactly that to a flagged organisation (2026-11-15 on:
 * `pullRequests { totalCount }` = 0 in every state, REST /pulls = 28 open).
 * Read as truth, that is "nothing in flight" — the most dangerous wrong
 * answer this page can give. The tell is free: main's history is full of
 * squash merges titled "… (#1756)", which cannot exist in a repository that
 * never had a pull request. Only those repositories pay for a REST read.
 */
export function graphqlBlindToPullRequests(node: unknown): boolean {
  const n = obj(node);
  if (Number(obj(n.everPullRequests).totalCount ?? 0) > 0) return false;
  const history = arr(obj(obj(obj(n.defaultBranchRef).target).history).nodes);
  return history.some((c) => /\(#\d+\)\s*$/.test(str(c.messageHeadline) ?? ""));
}

export function parseRepository(ref: RepoRef, node: unknown): RepoInput | null {
  const n = obj(node);
  const slug = str(n.nameWithOwner);
  if (!slug) return null;
  const branch = obj(n.defaultBranchRef);
  const target = obj(branch.target);
  return {
    repo: slug,
    url: str(n.url) ?? `https://github.com/${slug}`,
    projectId: ref.projectId,
    projectName: ref.projectName,
    defaultBranch: str(branch.name) ?? "main",
    mainSha: str(target.oid),
    mainChecks: rollupState(obj(target.statusCheckRollup).state),
    mainHistory: arr(obj(target.history).nodes).map((c) => ({
      sha: str(c.oid) ?? "",
      title: str(c.messageHeadline) ?? "",
      at: str(c.committedDate) ?? "",
    })),
    pullRequests: arr(obj(n.pullRequests).nodes).map((p) => parsePullRequest(slug, p)),
    live: deploymentLive(arr(obj(n.deployments).nodes)),
  };
}

// ── I/O ──────────────────────────────────────────────────────────────────────

export type ForgeRead = { repos: RepoInput[]; gaps: string[]; cost: number };

export async function readGithub(refs: RepoRef[], token: string): Promise<ForgeRead> {
  const batches: RepoRef[][] = [];
  for (let i = 0; i < refs.length; i += REPOS_PER_QUERY)
    batches.push(refs.slice(i, i + REPOS_PER_QUERY));
  const gaps: string[] = [];
  const blind: RepoInput[] = [];
  let cost = 0;
  const results = await mapPool(batches, GRAPHQL_AT_ONCE, async (batch) => {
    try {
      const res = await fetch(GITHUB_GRAPHQL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": "loki-in-flight",
        },
        body: JSON.stringify({ query: buildQuery(batch) }),
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
      if (!res.ok) {
        gaps.push(`GitHub answered ${res.status} for ${batch.length} repositories.`);
        return [];
      }
      const body = obj(await res.json());
      const data = obj(body.data);
      cost += Number(obj(data.rateLimit).cost ?? 0);
      // Partial errors (a renamed or private repo) come back beside the data.
      for (const e of arr(body.errors)) {
        const path: unknown = Array.isArray(e.path) ? e.path[0] : null;
        const ref = typeof path === "string" ? batch[Number(path.slice(1))] : undefined;
        gaps.push(
          ref
            ? `Could not read ${ref.owner}/${ref.name}: ${str(e.message) ?? "unknown error"}`
            : (str(e.message) ?? "GitHub error"),
        );
      }
      const parsed: RepoInput[] = [];
      for (const [i, ref] of batch.entries()) {
        const node = data[`r${i}`];
        const repo = parseRepository(ref, node);
        if (!repo) continue;
        if (graphqlBlindToPullRequests(node)) blind.push(repo);
        parsed.push(repo);
      }
      return parsed;
    } catch (e) {
      gaps.push(`GitHub did not answer: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  });
  // The blind repositories, read over REST in parallel (bounded), after every
  // GraphQL batch is in — never one after another inside a batch.
  await mapPool(blind, REST_REPOS_AT_ONCE, async (repo) => {
    const rest = await readPullRequestsRest(repo.repo, token);
    if (rest) repo.pullRequests = rest;
    else
      gaps.push(
        `${repo.repo}: GitHub hides its pull requests from this reader, and the fallback failed.`,
      );
  });
  return { repos: results.flat(), gaps, cost };
}

// ── REST fallback (only for repositories GraphQL cannot see) ──────────────────

/**
 * Conditional GETs: GitHub does not charge a 304 against the rate limit, so a
 * repository whose pull requests did not change since the last look costs
 * nothing. Keyed by URL and a hash of the token, so one person's cached body
 * is never served to another. Bounded.
 */
const etags = new Map<string, { etag: string; body: unknown }>();
const ETAG_MAX = 20_000;

async function restGet(url: string, token: string): Promise<{ status: number; body: unknown }> {
  const key = `${createHash("sha256").update(token).digest("hex").slice(0, 16)}:${url}`;
  const cached = etags.get(key);
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "loki-in-flight",
      ...(cached ? { "If-None-Match": cached.etag } : {}),
    },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (res.status === 304 && cached) return { status: 200, body: cached.body };
  if (!res.ok) return { status: res.status, body: null };
  const body: unknown = await res.json();
  const etag = res.headers.get("etag");
  if (etag) {
    etags.delete(key);
    etags.set(key, { etag, body });
    while (etags.size > ETAG_MAX) etags.delete(etags.keys().next().value as string);
  }
  return { status: res.status, body };
}

/** Pure: REST combined status → the same rollup GraphQL gives. */
export function restRollup(status: unknown): { checks: CheckState; contexts: CheckContext[] } {
  const s = obj(status);
  const contexts = arr(s.statuses).map((c) => ({
    name: str(c.context) ?? "status",
    state: rollupState(str(c.state)?.toUpperCase()),
    description: str(c.description),
  }));
  return {
    checks: contexts.length ? rollupState(str(s.state)?.toUpperCase()) : "none",
    contexts,
  };
}

async function readPullRequestsRest(
  slug: string,
  token: string,
): Promise<PullRequestInput[] | null> {
  const list = await restGet(
    `https://api.github.com/repos/${slug}/pulls?state=open&per_page=${PRS_PER_REPO}&sort=updated&direction=desc`,
    token,
  ).catch(() => null);
  if (!list || !Array.isArray(list.body)) return null;
  const rows = list.body as Gql[];
  // At most REST_STATUSES_AT_ONCE calls in flight per repository (GitHub's
  // secondary limit punishes bursts); unchanged statuses come back as free 304s.
  const out = await mapPool(rows, REST_STATUSES_AT_ONCE, async (p): Promise<PullRequestInput> => {
    const head = obj(p.head);
    const sha = str(head.sha);
    const status = sha
      ? await restGet(`https://api.github.com/repos/${slug}/commits/${sha}/status`, token).catch(
          () => null,
        )
      : null;
    const { checks, contexts } = restRollup(status?.body);
    return {
      repo: slug,
      number: Number(p.number),
      title: str(p.title) ?? "",
      url: str(p.html_url) ?? "",
      draft: p.draft === true,
      author: str(obj(p.user).login),
      branch: str(head.ref) ?? "",
      createdAt: str(p.created_at) ?? "",
      updatedAt: str(p.updated_at) ?? "",
      // The list does not carry mergeability; a clash still shows as a red check.
      mergeable: null,
      review: null,
      checks,
      contexts,
    };
  });
  return out;
}

/**
 * Where a live sha stands against the default branch, asked only for the few
 * sites whose sha is outside the history already read. One compare per such
 * site, ETag-cached. A 404/422 means GitHub has never seen the commit.
 */
export async function compareLiveToMain(
  slug: string,
  liveSha: string,
  branch: string,
  token: string,
): Promise<number | "unknown" | null> {
  if (!/^[0-9a-f]{7,40}$/i.test(liveSha) || !/^[A-Za-z0-9._/-]+$/.test(branch)) return null;
  const url = `https://api.github.com/repos/${slug}/compare/${liveSha}...${encodeURIComponent(branch)}`;
  try {
    const res = await restGet(url, token);
    if (res.status === 404 || res.status === 422) return "unknown";
    const body = obj(res.body);
    const status = str(body.status);
    if (status === "identical") return 0;
    if (status === "ahead" || status === "diverged") return Number(body.ahead_by ?? 0) || 0;
    if (status === "behind") return 0; // the site is AHEAD of main: nothing waits
    return null;
  } catch {
    return null;
  }
}

/** Map with at most `n` in flight, keeping input order. */
async function mapPool<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      while (next < xs.length) {
        const k = next++;
        out[k] = await fn(xs[k]);
      }
    }),
  );
  return out;
}
