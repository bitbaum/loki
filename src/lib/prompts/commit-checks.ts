/**
 * Whether the tests passed on single commits, read from GitHub (R138.3,
 * R5.6.2). The one reader for the PRD page and for an item's work trace, so
 * one sheet never says two things about one commit.
 *
 * What counts is decided here:
 *   - Only checks that test. A merge commit also carries "deploy", "ship" and
 *     the like, and a green deploy says nothing about the tests.
 *   - The commit's own result first. A squash merge usually has none: its files
 *     were tested on the pull request, and the repository's own workflow skips
 *     a second run of the same files (scripts/ci/tree-already-checked.sh). That
 *     result is taken only when the files are the same, by their tree: the pull
 *     request's last commit, or the test merge its verdict names. When main
 *     moved in between, the trees differ and the answer is "none".
 *
 * A finished result never changes and is read once per process.
 */
import type { AskGraph } from "@/lib/ci-checks-read";
import type { CommitChecks } from "./outcome";

export type CommitTests = {
  state: Exclude<CommitChecks, null>;
  /** Where the result came from. */
  on: "commit" | "pull-request";
};

type CheckNode = {
  name?: string;
  status?: string;
  conclusion?: string | null;
  /** A commit status has these instead of the two above. */
  context?: string;
  state?: string;
  description?: string | null;
};
type Tree = { tree?: { oid?: string }; statusCheckRollup?: Rollup };
type Rollup = { contexts?: { nodes?: Array<CheckNode | null> } } | null;
type PullNode = {
  mergeCommit?: { oid?: string } | null;
  commits?: { nodes?: Array<{ commit?: Tree }> };
};
type CommitNode = Tree & {
  oid?: string;
  associatedPullRequests?: { nodes?: Array<PullNode | null> };
};

/** A commit, and the pull request it says it merged, when it says so. */
export type AskedCommit = { sha: string; pull?: number | null };

const finished = new Map<string, CommitTests>();
/** Running, or never run: asked again after a while, not on every read of the page. */
const unfinished = new Map<string, { at: number; tests: CommitTests }>();
const ASK_AGAIN_MS = 60_000;
const KEEP = 2000;
const PER_QUERY = 20;
/** A page never asks for more than this at once; the newest are first. */
const COMMITS_MAX = 400;

const TESTS = /\b(?:ci|checks?|tests?|testing|unit|e2e|verify|typecheck|type-check|specs?)\b/i;
const DELIVERS = /\b(?:deploy|publish|release|ship|sweep|merge|downloads?)\b/i;
const BAD = new Set(["FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED"]);
const SAID_NOTHING = new Set(["SKIPPED", "NEUTRAL"]);

/** One word for all of a commit's checks that test something. */
export function checksState(nodes: ReadonlyArray<CheckNode | null>): CommitTests["state"] {
  const results = nodes.flatMap((node) => {
    const name = node?.name ?? node?.context ?? "";
    if (!node || !TESTS.test(name) || DELIVERS.test(name)) return [];
    if (node.context !== undefined)
      return [node.state === "PENDING" || node.state === "EXPECTED" ? "RUNNING" : node.state];
    return [node.status === "COMPLETED" ? node.conclusion : "RUNNING"];
  });
  if (results.some((r) => BAD.has(String(r)))) return "failed";
  if (results.includes("RUNNING")) return "running";
  const said = results.filter((r) => !SAID_NOTHING.has(String(r)));
  // One that was cancelled leaves the rest incomplete, so it is not a pass.
  return said.length > 0 && said.every((r) => r === "SUCCESS") ? "passed" : "none";
}

const contextsOf = (of: Tree | undefined) => of?.statusCheckRollup?.contexts?.nodes ?? [];

/** The test merge a pull request's verdict names: "… passed on merge 6638953a1f28". */
function testedMerge(nodes: ReadonlyArray<CheckNode | null>): string | null {
  for (const node of nodes) {
    if (node?.context !== "forge/verify" || node.state !== "SUCCESS") continue;
    const named = /\bpassed on merge ([0-9a-f]{12,40})$/.exec(node.description ?? "");
    if (named) return named[1]!;
  }
  return null;
}

const CONTEXTS = `statusCheckRollup { contexts(first: 100) { nodes {
  ... on CheckRun { name status conclusion }
  ... on StatusContext { context state description }
} } }`;
const PULL = `mergeCommit { oid } commits(last: 1) { nodes { commit { tree { oid } ${CONTEXTS} } } }`;
const COMMIT = `... on Commit { oid tree { oid } ${CONTEXTS}
  associatedPullRequests(first: 5) { nodes { ${PULL} } } }`;

/**
 * Asks one repository for many things at once, each under its own alias.
 * `keys` go into the query text, so they are commit names or numbers only.
 */
async function readMany<Node>(
  ask: AskGraph,
  repo: string,
  keys: readonly string[],
  field: (key: string) => string,
): Promise<Map<string, Node>> {
  const [owner, name] = repo.split("/");
  const out = new Map<string, Node>();
  const batches = Array.from({ length: Math.ceil(keys.length / PER_QUERY) }, (_, i) =>
    keys.slice(i * PER_QUERY, (i + 1) * PER_QUERY),
  );
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const res = await ask(
          `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
${batch.map((key, i) => `c${i}: ${field(key)}`).join("\n")}
} }`,
          { owner: owner!, name: name! },
        );
        if (!res.ok) return;
        const body = (await res.json()) as {
          data?: { repository?: Record<string, Node | null> | null };
        };
        batch.forEach((key, i) => {
          const node = body.data?.repository?.[`c${i}`];
          if (node) out.set(key, node);
        });
      } catch {
        // Not read: nothing is said about these commits.
      }
    }),
  );
  return out;
}

/**
 * The tests of each commit. A commit GitHub did not answer about is absent:
 * "not read" is not "not run".
 */
export async function readCommitTests(
  ask: AskGraph | null,
  repo: string | null,
  commits: ReadonlyArray<AskedCommit>,
): Promise<Map<string, CommitTests>> {
  const out = new Map<string, CommitTests>();
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return out;
  const wanted: string[] = [];
  const pullOf = new Map(commits.map((c) => [c.sha, c.pull ?? null]));
  for (const sha of pullOf.keys()) {
    const recent = unfinished.get(`${repo}@${sha}`);
    const had =
      finished.get(`${repo}@${sha}`) ??
      (recent && Date.now() - recent.at < ASK_AGAIN_MS ? recent.tests : null);
    if (had) out.set(sha, had);
    // The only text put into the query: checked to be a commit's name.
    else if (/^[0-9a-f]{7,40}$/.test(sha)) wanted.push(sha);
  }
  if (!ask || wanted.length === 0) return out;

  const settle = (sha: string, tests: CommitTests) => {
    out.set(sha, tests);
    const over = tests.state === "passed" || tests.state === "failed";
    const store = over ? finished : unfinished;
    if (store.size >= KEEP) store.delete(store.keys().next().value!);
    if (over) finished.set(`${repo}@${sha}`, tests);
    else unfinished.set(`${repo}@${sha}`, { at: Date.now(), tests });
  };

  const later: Array<{ sha: string; tree: string; tested: string; state: CommitTests["state"] }> =
    [];
  const read = await readMany<CommitNode>(
    ask,
    repo,
    wanted.slice(0, COMMITS_MAX),
    (sha) => `object(expression: "${sha}") { ${COMMIT} }`,
  );
  const mergedBy = (node: CommitNode, pulls: ReadonlyArray<PullNode | null | undefined>) =>
    pulls.find((p) => p?.mergeCommit?.oid && p.mergeCommit.oid === node.oid) ?? null;
  const untested: Array<{ sha: string; node: CommitNode; pull: PullNode | null }> = [];
  for (const [sha, node] of read) {
    const own = checksState(contextsOf(node));
    if (own !== "none") settle(sha, { state: own, on: "commit" });
    else
      untested.push({ sha, node, pull: mergedBy(node, node.associatedPullRequests?.nodes ?? []) });
  }
  // GitHub does not always link a merge to its pull request. The merge names
  // it, and the pull request has to name the merge back.
  const lost = untested.filter((u) => !u.pull && Number.isInteger(pullOf.get(u.sha)));
  const pulls = await readMany<PullNode>(
    ask,
    repo,
    [...new Set(lost.map((u) => String(pullOf.get(u.sha))))],
    (number) => `pullRequest(number: ${number}) { ${PULL} }`,
  );
  for (const u of lost) u.pull = mergedBy(u.node, [pulls.get(String(pullOf.get(u.sha)))]);

  for (const { sha, node, pull } of untested) {
    const head = pull?.commits?.nodes?.[0]?.commit;
    const tree = node.tree?.oid;
    const state = checksState(contextsOf(head));
    if (!head || !tree || state === "none") {
      settle(sha, { state: "none", on: "commit" });
    } else if (head.tree?.oid === tree) {
      settle(sha, { state, on: "pull-request" });
    } else {
      const tested = state === "passed" ? testedMerge(contextsOf(head)) : null;
      if (tested) later.push({ sha, tree, tested, state });
      else settle(sha, { state: "none", on: "commit" });
    }
  }

  if (later.length > 0) {
    const merges = await readMany<Tree>(
      ask,
      repo,
      [...new Set(later.map((l) => l.tested))],
      (sha) => `object(expression: "${sha}") { ... on Commit { tree { oid } } }`,
    );
    for (const { sha, tree, tested, state } of later) {
      const merge = merges.get(tested);
      // The test merge was not answered for: not read, so nothing is said.
      if (!merge) continue;
      settle(
        sha,
        merge.tree?.oid === tree ? { state, on: "pull-request" } : { state: "none", on: "commit" },
      );
    }
  }
  return out;
}
