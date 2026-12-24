/**
 * A changed PRD that waits for its owner's yes (R5.6.6): an open pull request
 * whose title starts with "[PRD]" and that touches nothing but one plan's
 * folder. Read and answered with the person's own GitHub sign-in, so GitHub
 * decides what they may see and merge.
 *
 * Accepting never goes round a check: one that runs or failed stops it, and
 * so does a commit that arrived after the person looked.
 */
import { GITHUB_API_BASE } from "@/lib/github-api";
import { pickPrdFile } from "./mirror";

export type PrdProposal = {
  number: number;
  /** The title without its "[PRD]". */
  title: string;
  url: string;
  slug: string;
  /** The commit that was read; accepting names it. */
  head: string;
  /** The branch it goes into. */
  into: string;
  /** The plan is new with it. */
  isNew: boolean;
  /** ISO. */
  at: string | null;
  /** What it takes out and puts in, line by line; empty when GitHub does not show it. */
  lines: Array<{ kind: "added" | "removed"; text: string }>;
  /** Changed lines past those shown. */
  more: number;
  /** Other files of the plan's folder it changes, by name: their lines are not shown. */
  also: string[];
};

/** One call to GitHub: the answer's status and its JSON. */
export type GithubCall = (
  path: string,
  init?: { method: string; body: unknown },
) => Promise<{ status: number; json: unknown }>;

export function githubCall(token: string): GithubCall {
  return async (path, init) => {
    const res = await fetch(`${GITHUB_API_BASE}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: `Bearer ${token}`,
        ...(init ? { "Content-Type": "application/json" } : {}),
      },
      ...(init ? { body: JSON.stringify(init.body) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
}

type Pull = {
  number?: number;
  title?: string;
  html_url?: string;
  state?: string;
  draft?: boolean;
  node_id?: string;
  created_at?: string;
  head?: { sha?: string };
  base?: { ref?: string };
};
type PullFile = { filename?: string; previous_filename?: string; status?: string; patch?: string };

const TITLE = /^\[PRD\]\s*/i;
const LINES_SHOWN = 120;
const FILES_PAGE = 100;

/** The one plan all these files belong to, or null when any lies outside it. */
export function planOfFiles(files: readonly PullFile[]): string | null {
  const slugs = new Set<string | null>();
  for (const file of files)
    for (const name of [file.filename, file.previous_filename])
      if (name !== undefined) slugs.add(/^docs\/prd\/([\w-][\w.-]*)\/[^/]/.exec(name)?.[1] ?? null);
  const [slug] = slugs;
  return slugs.size === 1 ? (slug ?? null) : null;
}

/** A patch's changed lines, without the ones that only frame them. */
export function changedLines(patch: string): PrdProposal["lines"] {
  return patch.split("\n").flatMap((line): PrdProposal["lines"] => {
    const kind = line[0] === "+" ? "added" : line[0] === "-" ? "removed" : null;
    const text = line.slice(1).trim();
    return kind && text ? [{ kind, text }] : [];
  });
}

async function readOne(call: GithubCall, repo: string, pull: Pull): Promise<PrdProposal | null> {
  const { number, title = "", head, base } = pull;
  if (!number || !head?.sha || !base?.ref || pull.state !== "open" || !TITLE.test(title))
    return null;
  const { status, json } = await call(
    `/repos/${repo}/pulls/${number}/files?per_page=${FILES_PAGE}`,
  );
  const files = status === 200 && Array.isArray(json) ? (json as PullFile[]) : [];
  // A full page may hide a file outside the plan's folder.
  if (files.length === 0 || files.length >= FILES_PAGE) return null;
  const slug = planOfFiles(files);
  if (!slug) return null;
  const names = files
    .filter((f) => f.status !== "removed")
    .map((f) => f.filename!.slice(`docs/prd/${slug}/`.length))
    .filter((name) => !name.includes("/"));
  const main = pickPrdFile(names);
  const file = files.find((f) => f.filename === `docs/prd/${slug}/${main}`);
  const lines = changedLines(file?.patch ?? "");
  return {
    number,
    title: title.replace(TITLE, "").trim() || slug,
    url: pull.html_url ?? "",
    slug,
    head: head.sha,
    into: base.ref,
    isNew: file?.status === "added",
    at: pull.created_at ?? null,
    lines: lines.slice(0, LINES_SHOWN),
    more: Math.max(0, lines.length - LINES_SHOWN),
    also: files.filter((f) => f !== file).map((f) => f.filename!.slice(`docs/prd/${slug}/`.length)),
  };
}

/** The proposals that wait, newest first; null when GitHub could not be read. */
export async function readProposals(call: GithubCall, repo: string): Promise<PrdProposal[] | null> {
  const { status, json } = await call(`/repos/${repo}/pulls?state=open&per_page=100`);
  if (status !== 200 || !Array.isArray(json)) return null;
  const pulls = (json as Pull[]).filter((p) => TITLE.test(p.title ?? "")).slice(0, 8);
  const read = await Promise.all(pulls.map((p) => readOne(call, repo, p)));
  return read.filter((p): p is PrdProposal => p !== null);
}

export type ProposalAnswer = { ok: true } | { ok: false; status: 409 | 502; why: string };
const no = (why: string, status: 409 | 502 = 409): ProposalAnswer => ({ ok: false, status, why });

/** Reads the pull request again: an answer is to what the person saw. */
async function reread(call: GithubCall, repo: string, seen: { number: number; head: string }) {
  const { status, json } = await call(`/repos/${repo}/pulls/${seen.number}`);
  if (status !== 200) return no("GitHub could not be read just now. Nothing was changed.", 502);
  const pull = json as Pull;
  const proposal = await readOne(call, repo, pull);
  if (!proposal) return no("This is not a waiting PRD version any more.");
  if (proposal.head !== seen.head)
    return no("The proposal changed since you looked. Read it again, then decide.");
  return { proposal, pull };
}

export async function acceptProposal(
  call: GithubCall,
  repo: string,
  seen: { number: number; head: string },
): Promise<ProposalAnswer> {
  const read = await reread(call, repo, seen);
  if ("ok" in read) return read;
  const at = `/repos/${repo}/commits/${seen.head}`;
  const [runs, statuses] = await Promise.all([
    call(`${at}/check-runs?per_page=100`),
    call(`${at}/status`),
  ]);
  if (runs.status !== 200 || statuses.status !== 200)
    return no("Its checks could not be read, so it was not accepted. Try again.", 502);
  const checks = (runs.json as { check_runs?: Array<{ status?: string; conclusion?: string }> })
    .check_runs;
  const older = (statuses.json as { statuses?: Array<{ state?: string }> }).statuses ?? [];
  if (checks?.some((c) => c.status !== "completed") || older.some((s) => s.state === "pending"))
    return no("Its checks are still running. Accept it when they are done.");
  const fine = new Set(["success", "neutral", "skipped"]);
  if (
    checks?.some((c) => !fine.has(c.conclusion ?? "")) ||
    older.some((s) => s.state !== "success")
  )
    return no("A check failed on it, so it was not accepted.");
  if (read.pull.draft) {
    const ready = await call("/graphql", {
      method: "POST",
      body: {
        query:
          "mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{isDraft}}}",
        variables: { id: read.pull.node_id },
      },
    });
    if (ready.status !== 200 || (ready.json as { errors?: unknown } | null)?.errors)
      return no("Your GitHub sign-in may not accept it. Nothing was changed.");
  }
  const merged = await call(`/repos/${repo}/pulls/${seen.number}/merge`, {
    method: "PUT",
    body: {
      merge_method: "squash",
      sha: seen.head,
      commit_title: `docs(prd): ${read.proposal.title} (#${seen.number})`,
    },
  });
  if (merged.status === 200) return { ok: true };
  if (merged.status === 403 || merged.status === 404)
    return no("Your GitHub sign-in may not merge into this repository.");
  return no(
    "GitHub did not merge it: the repository asks for something more. Open it to see what.",
  );
}

export async function declineProposal(
  call: GithubCall,
  repo: string,
  seen: { number: number; head: string },
): Promise<ProposalAnswer> {
  const read = await reread(call, repo, seen);
  if ("ok" in read) return read;
  const closed = await call(`/repos/${repo}/pulls/${seen.number}`, {
    method: "PATCH",
    body: { state: "closed" },
  });
  return closed.status === 200 ? { ok: true } : no("It could not be closed just now.", 502);
}
