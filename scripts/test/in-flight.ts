/**
 * In flight's reasoning, on the shapes the forge and the runner really send.
 *
 * What this pins, each from a case seen on the owner's own fleet (2026-11-21:
 * 78 changes, 25 red, 9 of them one repository):
 *   - every change lands in exactly one lane, and "a check that could not
 *     run" is the robot's turn, not a failure an agent must fix;
 *   - a repository with NO checks cannot "wait for a check";
 *   - nine red PRs in one repository are ONE insight, ranked first, and the
 *     cause they share is quoted with the per-PR hash removed;
 *   - one change across many repositories is one campaign;
 *   - a live sha placed in main's history gives "N behind"; outside it, "far";
 *   - a local branch whose PR is open is still unsaved, and says so;
 *   - GraphQL bodies parse, and a runner's payload is bounded.
 *
 * Run: npx tsx scripts/test/in-flight.ts
 */
import assert from "node:assert/strict";
import {
  buildInFlight,
  campaignKey,
  classifyPullRequest,
  commitsBehind,
  failureCause,
  sharedCause,
  type PullRequestInput,
  type RepoInput,
} from "@/lib/in-flight/model";
import { buildQuery, parseGithubRepo, parseRepository } from "@/lib/in-flight/github";
import { commitFromHealth } from "@/lib/in-flight/live";
import { sanitizeLocalGitState, LOCAL_GIT_LIMITS } from "@/lib/in-flight/local-git";
import { localGitStatesFor, rememberLocalGitState } from "@/lib/in-flight/local-git-store";
import { SAFE_BRANCH } from "@/lib/project-dispatch";

let n = 0;
const test = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const NOW = Date.parse("2026-11-21T15:00:00Z");

function pr(over: Partial<PullRequestInput> = {}): PullRequestInput {
  return {
    repo: "acme/web",
    number: 1,
    title: "feat: something",
    url: "https://github.com/acme/web/pull/1",
    draft: false,
    author: "a",
    branch: "feat/x",
    createdAt: "2026-11-20T10:00:00Z",
    updatedAt: "2026-11-20T10:00:00Z",
    mergeable: "mergeable",
    review: null,
    checks: "none",
    contexts: [],
    ...over,
  };
}

function repo(over: Partial<RepoInput> = {}): RepoInput {
  return {
    repo: "acme/web",
    url: "https://github.com/acme/web",
    projectId: "p-web",
    projectName: "web",
    defaultBranch: "main",
    mainSha: "aaaaaaa1111111111111111111111111111111111",
    mainChecks: "success",
    mainHistory: [],
    pullRequests: [],
    live: null,
    ...over,
  };
}

const red = (description: string) => ({
  checks: "failure" as const,
  contexts: [{ name: "forge/verify", state: "failure" as const, description }],
});

console.log("in-flight");

test("lanes: draft and hold are the person's, whatever the checks say", () => {
  assert.equal(classifyPullRequest(pr({ draft: true, ...red("x") }), true).lane, "you");
  assert.equal(classifyPullRequest(pr({ title: "LEGAL — needs George: terms" }), true).lane, "you");
  assert.equal(
    classifyPullRequest(pr({ title: "feat(site): canonical address (HOLD until DNS)" }), true)
      .reason,
    "hold",
  );
});

test("lanes: a conflict and a red check are an agent's; a retry is the robot's", () => {
  assert.equal(classifyPullRequest(pr({ mergeable: "conflicting" }), true).reason, "conflict");
  assert.equal(
    classifyPullRequest(pr(red("verify failed on merge 25322bb77cd3 (exit 1)")), true).lane,
    "failed",
  );
  const retry = classifyPullRequest(
    pr(red("could not verify yet (exit 75) — the next run retries")),
    true,
  );
  assert.deepEqual([retry.lane, retry.reason], ["waiting", "retrying"]);
});

test("lanes: no checks means waiting only where checks exist", () => {
  assert.equal(classifyPullRequest(pr(), true).reason, "not_checked");
  assert.equal(classifyPullRequest(pr(), false).reason, "no_checks");
  assert.equal(classifyPullRequest(pr(), false).lane, "ready");
  assert.equal(classifyPullRequest(pr({ review: "review_required" }), false).lane, "you");
  assert.equal(classifyPullRequest(pr({ checks: "success" }), true).reason, "green");
  assert.equal(classifyPullRequest(pr({ checks: "pending" }), true).reason, "checking");
});

test("failure cause drops what differs per PR", () => {
  assert.equal(
    failureCause("verify failed on merge df4232dea1e9: test — scripts/test/a.ts (+3 files)"),
    failureCause("verify failed on merge bba485293f94: test — scripts/test/a.ts (+1 file)"),
  );
  assert.equal(
    sharedCause([
      "verify failed on merge df4232dea1e9: lint — src/a.ts",
      "verify failed on merge 1234567: lint — src/a.ts",
      null,
    ])?.count,
    2,
  );
  assert.equal(
    sharedCause([
      "verify failed on merge df4232dea1e9 (exit 1)",
      "verify failed on merge 1234567 (exit 1)",
    ]),
    null,
    "a cause that names no step or file is not evidence",
  );
  assert.equal(sharedCause(["one thing", "another thing"]), null);
});

test("nine red PRs in one repository are one insight, ranked first, with the cause", () => {
  const prs = Array.from({ length: 9 }, (_, i) =>
    pr({
      number: 1740 + i,
      title: `fix: thing ${i}`,
      ...red(`verify failed on merge ${(i + 0xabcdef0).toString(16)}: test — scripts/test/x.ts`),
    }),
  );
  const out = buildInFlight({
    repos: [
      repo({ pullRequests: prs }),
      repo({
        repo: "acme/api",
        projectName: "api",
        projectId: "p-api",
        pullRequests: [pr({ repo: "acme/api", draft: true })],
      }),
    ],
    local: [],
    machines: [],
    now: NOW,
  });
  assert.equal(out.counts.failed, 9);
  assert.equal(out.counts.you, 1);
  const top = out.insights[0];
  assert.equal(top.kind, "shared_failure");
  assert.equal(top.unblocks, 9);
  assert.match(top.because, /9 of them stop at the same place/);
  assert.ok(top.action.type === "dispatch" && top.action.kind === "fix_main");
  assert.ok(out.items.filter((i) => i.lane === "failed").every((i) => i.groupId === top.id));
});

test("main itself red is said as main, not as nine bugs", () => {
  const prs = Array.from({ length: 3 }, (_, i) => pr({ number: i + 1, ...red("verify failed") }));
  const out = buildInFlight({
    repos: [repo({ mainChecks: "failure", pullRequests: prs })],
    local: [],
    machines: [],
    now: NOW,
  });
  assert.match(out.insights[0].headline, /main itself fails/);
});

test("one change across repositories is one campaign", () => {
  assert.equal(
    campaignKey("chore(ci): one check per change — remove the merge sweep (#6)"),
    campaignKey("chore(ci): one check per change — remove the merge sweep (#25)"),
  );
  const repos = ["a", "b", "c", "d"].map((r) =>
    repo({
      repo: `acme/${r}`,
      projectName: r,
      pullRequests: [
        pr({
          repo: `acme/${r}`,
          title: "chore(ci): one check per change — remove the merge sweep (#4)",
        }),
      ],
    }),
  );
  const out = buildInFlight({ repos, local: [], machines: [], now: NOW });
  const c = out.insights.find((i) => i.kind === "campaign");
  assert.ok(c);
  assert.equal(c.itemIds.length, 4);
});

test("live: N behind inside the history, far behind outside it, nothing when equal", () => {
  const history = ["c3", "c2", "c1"].map((s, i) => ({
    sha: s.repeat(20),
    title: `t${i}`,
    at: "2026-11-20T00:00:00Z",
  }));
  const base = repo({ mainSha: history[0].sha, mainHistory: history });
  assert.equal(
    commitsBehind({
      ...base,
      live: { sha: history[2].sha.slice(0, 7), source: "site", url: null, checkedAt: "" },
    }),
    2,
  );
  assert.equal(
    commitsBehind({ ...base, live: { sha: "deadbee", source: "site", url: null, checkedAt: "" } }),
    -1,
  );
  assert.equal(
    commitsBehind({
      ...base,
      live: { sha: history[0].sha, source: "site", url: null, checkedAt: "" },
    }),
    0,
  );
  assert.equal(commitsBehind(base), null);
  const out = buildInFlight({
    repos: [
      {
        ...base,
        live: { sha: history[1].sha, source: "site", url: "https://web.example", checkedAt: "" },
      },
    ],
    local: [],
    machines: [],
    now: NOW,
  });
  assert.equal(out.counts.merged, 1);
  assert.equal(out.items[0].count, 1);
});

test("live: a deployment record far behind main is a gap, not a claim", () => {
  const history = ["c3", "c2", "c1"].map((s) => ({
    sha: s.repeat(20),
    title: s,
    at: "2026-11-20T00:00:00Z",
  }));
  const base = repo({ mainSha: history[0].sha, mainHistory: history });
  const out = buildInFlight({
    repos: [{ ...base, live: { sha: "a1c3e76", source: "deployment", url: null, checkedAt: "" } }],
    local: [],
    machines: [],
    now: NOW,
  });
  assert.equal(out.counts.merged, 0);
  assert.match(out.gaps.join(" "), /deployment record is older/);
  const site = buildInFlight({
    repos: [{ ...base, live: { sha: "a1c3e76", source: "site", url: null, checkedAt: "" } }],
    local: [],
    machines: [],
    now: NOW,
  });
  assert.equal(site.counts.merged, 1, "the site's own word still counts, however far behind");
});

test("live: GitHub's direct answer places a far sha; an unknown commit is a gap", () => {
  const history = ["c3", "c2", "c1"].map((s) => ({
    sha: s.repeat(20),
    title: s,
    at: "2026-11-20T00:00:00Z",
  }));
  const base = repo({ mainSha: history[0].sha, mainHistory: history });
  const far = { sha: "59decdf", source: "site" as const, url: null, checkedAt: "" };
  assert.equal(commitsBehind({ ...base, live: { ...far, behindBy: 41 } }), 41);
  assert.equal(
    commitsBehind({ ...base, live: { ...far, source: "deployment", behindBy: 1783 } }),
    -1,
    "a stale deployment record placed exactly is still a stale record",
  );
  const out = buildInFlight({
    repos: [{ ...base, live: { ...far, behindBy: "unknown" } }],
    local: [],
    machines: [],
    now: NOW,
  });
  assert.equal(out.counts.merged, 0, "a commit main never had is not 'behind'");
  assert.match(out.gaps.join(" "), /commit GitHub has never seen/);
});

test("local: unpushed work is its own lane, ranked above waiting; an open PR is named", () => {
  const out = buildInFlight({
    repos: [repo({ pullRequests: [pr({ branch: "feat/x", checks: "pending" })] })],
    local: [
      {
        machine: "laptop",
        repo: "web",
        projectId: null,
        branch: "feat/x",
        unpushed: 2,
        lastCommitAt: null,
        subject: "wip",
      },
      {
        machine: "laptop",
        repo: "web",
        projectId: null,
        branch: "feat/y",
        unpushed: 7,
        lastCommitAt: null,
        subject: null,
      },
      {
        machine: "laptop",
        repo: "web",
        projectId: null,
        branch: "pushed",
        unpushed: 0,
        lastCommitAt: null,
        subject: null,
      },
    ],
    machines: [],
    now: NOW,
  });
  assert.equal(out.counts.local, 2);
  const x = out.items.find((i) => i.branch === "feat/x" && i.kind === "branch");
  assert.match(x?.detail ?? "", /pull request is open/);
  const unsaved = out.insights.find((i) => i.kind === "unsaved");
  assert.ok(unsaved && unsaved.action.type === "dispatch" && unsaved.action.branch === "feat/y");
  assert.equal(
    out.items.find((i) => i.kind === "branch")?.projectId,
    "p-web",
    "joined to the project by repo name",
  );
});

test("github: repo urls, safe query, parsed body", () => {
  assert.deepEqual(parseGithubRepo("https://github.com/bitbaum/loki.git"), {
    owner: "bitbaum",
    name: "loki",
  });
  assert.deepEqual(parseGithubRepo("git@github.com:bitbaum/kits.git"), {
    owner: "bitbaum",
    name: "kits",
  });
  assert.equal(parseGithubRepo("https://gitlab.com/bitbaum/kits"), null);
  const q = buildQuery([
    { owner: "acme", name: "web", projectId: null, projectName: "web" },
    { owner: 'x") { evil }', name: "y", projectId: null, projectName: "y" },
  ]);
  assert.ok(q.includes('repository(owner: "acme", name: "web")'));
  assert.ok(!q.includes("evil"), "owner/name are validated, never interpolated raw");
  const parsed = parseRepository(
    { owner: "acme", name: "web", projectId: "p", projectName: "web" },
    {
      nameWithOwner: "acme/web",
      url: "https://github.com/acme/web",
      defaultBranchRef: {
        name: "main",
        target: {
          oid: "abc",
          statusCheckRollup: { state: "FAILURE" },
          history: {
            nodes: [{ oid: "abc", messageHeadline: "x", committedDate: "2026-11-21T00:00:00Z" }],
          },
        },
      },
      deployments: {
        nodes: [
          {
            createdAt: "2026-11-20T00:00:00Z",
            commitOid: "def",
            latestStatus: { state: "SUCCESS", environmentUrl: "https://web.example" },
          },
        ],
      },
      pullRequests: {
        nodes: [
          {
            number: 7,
            title: "t",
            url: "u",
            isDraft: false,
            createdAt: "c",
            updatedAt: "u",
            headRefName: "b",
            mergeable: "CONFLICTING",
            reviewDecision: "REVIEW_REQUIRED",
            author: { login: "z" },
            commits: {
              nodes: [
                {
                  commit: {
                    statusCheckRollup: {
                      state: "PENDING",
                      contexts: {
                        nodes: [
                          {
                            __typename: "CheckRun",
                            name: "ci",
                            status: "IN_PROGRESS",
                            conclusion: null,
                            title: null,
                          },
                        ],
                      },
                    },
                  },
                },
              ],
            },
          },
        ],
      },
    },
  );
  assert.ok(parsed);
  assert.equal(parsed.mainChecks, "failure");
  assert.equal(parsed.live?.sha, "def");
  assert.equal(parsed.pullRequests[0].mergeable, "conflicting");
  assert.equal(parsed.pullRequests[0].review, "review_required");
  assert.equal(parsed.pullRequests[0].contexts[0].state, "pending");
  assert.equal(
    parseRepository({ owner: "a", name: "b", projectId: null, projectName: "b" }, null),
    null,
  );
});

test("live: a health body names its commit in the shapes apps use", () => {
  assert.equal(commitFromHealth({ ok: true, commit: "6a3be90" }), "6a3be90");
  assert.equal(commitFromHealth({ ok: true, build: "a2d864efc232" }), "a2d864efc232");
  assert.equal(commitFromHealth({ build: "0.8.85" }), null);
  assert.equal(
    commitFromHealth({ version: { sha: "E2CB3A27183954AF0F5E44CF231975EFE12270A1" } }),
    "e2cb3a27183954af0f5e44cf231975efe12270a1",
  );
  assert.equal(commitFromHealth({ commit: "not-a-sha" }), null);
  assert.equal(commitFromHealth("ok"), null);
});

test("runner payload: bounded, typed, empty branches dropped", () => {
  assert.equal(sanitizeLocalGitState({ repos: [] }), null, "a report must name its machine");
  const big = {
    machine: "laptop",
    repos: Array.from({ length: 500 }, (_, i) => ({
      repo: `r${i}`,
      dirty: -4,
      branches: [
        { branch: "a", unpushed: 3, lastCommitAt: "nope", subject: "x".repeat(5000) },
        { branch: "b", unpushed: 0 },
      ],
    })),
  };
  const s = sanitizeLocalGitState(big);
  assert.ok(s);
  assert.equal(s.repos.length, LOCAL_GIT_LIMITS.repos);
  assert.equal(s.repos[0].dirty, 0);
  assert.equal(s.repos[0].branches.length, 1);
  assert.equal(s.repos[0].branches[0].lastCommitAt, null);
  assert.equal(s.repos[0].branches[0].subject?.length, LOCAL_GIT_LIMITS.text);
});

test("runner payload store: per user, per machine, expires with the heartbeat", () => {
  const state = { machine: "m1", observedAt: "2026-11-21T00:00:00Z", repos: [] };
  rememberLocalGitState("u1", state, NOW, "laptop-1");
  rememberLocalGitState("u1", state, NOW, "laptop-2");
  rememberLocalGitState("u2", state, NOW);
  const reports = localGitStatesFor("u1", NOW + 60_000);
  assert.deepEqual(
    reports.map((report) => report.machineId),
    ["laptop-1", "laptop-2"],
  );
  const board = buildInFlight({
    repos: [],
    machines: [],
    gaps: [],
    now: NOW,
    local: reports.map(({ machine, machineId }) => ({
      machine,
      machineId,
      repo: "loki",
      projectId: null,
      branch: "same-branch",
      unpushed: 1,
      lastCommitAt: null,
      subject: null,
    })),
  });
  assert.equal(new Set(board.items.map((item) => item.id)).size, 2);
  assert.equal(localGitStatesFor("u3", NOW).length, 0);
  assert.equal(
    localGitStatesFor("u1", NOW + 21 * 60_000).length,
    0,
    "a sleeping laptop stops vouching",
  );
});

test("dispatch: a branch name is accepted only as git would write it", () => {
  for (const ok of ["feat/in-flight", "fix/a.b_c-1", "main"]) assert.ok(SAFE_BRANCH.test(ok), ok);
  for (const bad of ["../etc", "a b", "x`rm`", "/abs", "a;b", ""])
    assert.ok(!SAFE_BRANCH.test(bad), bad);
});

console.log(`in-flight: ${n} passed`);
