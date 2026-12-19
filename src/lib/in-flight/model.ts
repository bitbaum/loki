/**
 * In flight — every change a person has between "written" and "live", on one
 * screen, with whose move it is.
 *
 * WHY THIS EXISTS. An operator with agents on several repositories loses the
 * thread of where work is: a branch only on the laptop, a pull request nobody
 * checked, a check that failed three days ago, a merge the site never picked
 * up. Each of those lives on a different machine with its own vocabulary, so
 * "what is waiting, and on whom?" had no answer short of opening five tabs.
 *
 * This module is the PURE half: given what the forge, the runner and the live
 * sites reported, put every change in exactly one lane and say what to do
 * next. It holds no I/O so the reasoning can be tested on real-shaped data
 * and reused (the page, Loki's chat, a digest) without re-deriving it.
 *
 * The "smart" part is deliberately small and explainable — every insight
 * names its evidence, because a recommendation the reader cannot check is a
 * recommendation they will not trust:
 *   - many PRs in one repository failing the same check is ONE problem (main
 *     or the check is broken), not N;
 *   - the same title across many repositories is ONE campaign;
 *   - a repository that runs no checks cannot "wait for the robot";
 *   - one next move, ranked by how much it unblocks.
 */

// ─── Inputs (normalised by the adapters in this folder) ──────────────────────

export type CheckState = "success" | "failure" | "pending" | "none";

export type CheckContext = {
  name: string;
  state: CheckState;
  /** The check's own one-line explanation, when it gives one. */
  description: string | null;
};

export type PullRequestInput = {
  repo: string; // owner/name
  number: number;
  title: string;
  url: string;
  draft: boolean;
  author: string | null;
  branch: string;
  createdAt: string;
  updatedAt: string;
  /** GitHub's mergeability: null while it is still being computed. */
  mergeable: "mergeable" | "conflicting" | null;
  /** "review_required" | "changes_requested" | "approved" | null (no rule). */
  review: "review_required" | "changes_requested" | "approved" | null;
  checks: CheckState;
  contexts: CheckContext[];
};

export type RepoInput = {
  repo: string;
  url: string;
  /** Loki's project this repository belongs to (dispatch target). */
  projectId: string | null;
  projectName: string;
  defaultBranch: string;
  mainSha: string | null;
  mainChecks: CheckState;
  /** Newest first. Enough to place a live sha and count how far behind it is. */
  mainHistory: { sha: string; title: string; at: string }[];
  pullRequests: PullRequestInput[];
  /** What is serving, if anything said so. null = nobody reported a version. */
  live: LiveVersion | null;
};

export type LiveVersion = {
  sha: string;
  /** How we know: the site said so, or a deployment record did. */
  source: "site" | "deployment";
  url: string | null;
  checkedAt: string;
  /**
   * Set when the sha is outside the history read and GitHub was asked
   * directly: how many commits main is ahead, or "unknown" when GitHub has
   * never seen the commit (a site built from an unpublished merge — the
   * forge's own check merge, seen on diplodoctor 2026-11-21).
   */
  behindBy?: number | "unknown";
};

export type LocalBranchInput = {
  /** Machine label as the runner reported it (hostname-ish). */
  machine: string;
  machineId?: string;
  repo: string; // project / folder name as the runner knows it
  projectId: string | null;
  branch: string;
  /** Commits on this branch that no remote has. */
  unpushed: number;
  lastCommitAt: string | null;
  subject: string | null;
};

export type MachineInput = {
  id: string;
  label: string;
  kind: "computer" | "cloud" | "forge" | "server";
  /** ISO of the last heartbeat; null = never seen. */
  seenAt: string | null;
  online: boolean;
  note: string | null;
};

// ─── Output ──────────────────────────────────────────────────────────────────

export const LANES = ["local", "waiting", "failed", "you", "ready", "merged"] as const;
export type Lane = (typeof LANES)[number];

/** Whose move a lane is. The question the screen exists to answer. */
export const LANE_OWNER: Record<Lane, "agent" | "robot" | "you"> = {
  local: "agent",
  waiting: "robot",
  failed: "agent",
  you: "you",
  ready: "robot",
  merged: "robot",
};

export type ItemKind = "branch" | "pr" | "undeployed";

export type Reason =
  | "unpushed"
  | "not_checked"
  | "checking"
  | "retrying"
  | "check_failed"
  | "conflict"
  | "draft"
  | "hold"
  | "review_required"
  | "changes_requested"
  | "green"
  | "no_checks"
  | "behind_live";

export type FlightItem = {
  id: string;
  kind: ItemKind;
  lane: Lane;
  reason: Reason;
  repo: string;
  projectId: string | null;
  projectName: string;
  title: string;
  url: string | null;
  number?: number;
  branch?: string;
  /** For a failed check: the check's own words. */
  detail?: string | null;
  updatedAt: string | null;
  ageDays: number | null;
  /** Unpushed commits, or commits main is ahead of live. */
  count?: number;
  machine?: string;
  /** Set when this item belongs to a group insight (shared failure, campaign). */
  groupId?: string;
};

export type InsightKind =
  "shared_failure" | "campaign" | "stale" | "unsaved" | "behind" | "waiting_on_you" | "ready";

export type Insight = {
  id: string;
  kind: InsightKind;
  /** One sentence a person reads. Never jargon without its meaning. */
  headline: string;
  /** The evidence, so it can be checked. */
  because: string;
  itemIds: string[];
  /** How many changes acting on this would unblock. Drives ranking. */
  unblocks: number;
  repo?: string;
  projectId?: string | null;
  action: InsightAction;
};

export type InsightAction =
  | {
      type: "dispatch";
      projectId: string;
      kind: "fix_main" | "fix_pr" | "rebase_pr" | "push_branch";
      pr?: number;
      branch?: string;
      label: string;
    }
  | { type: "open"; url: string; label: string }
  | { type: "filter"; lane: Lane; label: string };

export type InFlight = {
  generatedAt: string;
  items: FlightItem[];
  insights: Insight[];
  counts: Record<Lane, number>;
  live: { repo: string; projectName: string; sha: string; url: string | null }[];
  machines: MachineInput[];
  /** Things we could not read, said plainly so absence is not read as "clear". */
  gaps: string[];
};

// ─── Classification ──────────────────────────────────────────────────────────

/** Titles that mean "a person decides" whatever the robots say. */
const HOLD = /\b(HOLD|DO NOT MERGE|WIP|needs (george|owner|review|decision))\b|^LEGAL\b/i;
/** A check that could not run is not a check that failed. */
const RETRYING = /could not verify yet|will retry|retries|retrying|queued behind|lock timeout/i;

const DAY = 86_400_000;
const ageDays = (iso: string | null, now: number) =>
  iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / DAY)) : null;

export function classifyPullRequest(
  pr: PullRequestInput,
  repoRunsChecks: boolean,
): { lane: Lane; reason: Reason; detail: string | null } {
  const failing = pr.contexts.find((c) => c.state === "failure");
  const detail = failing?.description ?? null;

  if (pr.draft) return { lane: "you", reason: "draft", detail: null };
  if (HOLD.test(pr.title)) return { lane: "you", reason: "hold", detail: null };
  if (pr.mergeable === "conflicting") return { lane: "failed", reason: "conflict", detail: null };
  if (pr.checks === "failure") {
    // Every failing context only says "try again later" → still the robot's turn.
    const failures = pr.contexts.filter((c) => c.state === "failure");
    if (failures.length > 0 && failures.every((c) => RETRYING.test(c.description ?? ""))) {
      return { lane: "waiting", reason: "retrying", detail };
    }
    return { lane: "failed", reason: "check_failed", detail };
  }
  if (pr.review === "changes_requested")
    return { lane: "you", reason: "changes_requested", detail: null };
  if (pr.checks === "pending") return { lane: "waiting", reason: "checking", detail: null };
  if (pr.checks === "none") {
    // A repository with no checks at all has nothing to wait for — calling it
    // "waiting" would promise a robot that does not exist.
    if (repoRunsChecks) return { lane: "waiting", reason: "not_checked", detail: null };
    if (pr.review === "review_required")
      return { lane: "you", reason: "review_required", detail: null };
    return { lane: "ready", reason: "no_checks", detail: null };
  }
  if (pr.review === "review_required")
    return { lane: "you", reason: "review_required", detail: null };
  return { lane: "ready", reason: "green", detail: null };
}

/** Does this repository run checks at all? Evidence from main or any PR. */
export function repoRunsChecks(repo: RepoInput): boolean {
  return repo.mainChecks !== "none" || repo.pullRequests.some((p) => p.checks !== "none");
}

/** Where the live sha sits in main's history: commits main is ahead of live. */
export function commitsBehind(repo: RepoInput): number | null {
  if (!repo.live || !repo.mainSha) return null;
  const live = repo.live.sha.toLowerCase();
  if (repo.mainSha.toLowerCase().startsWith(live) || live.startsWith(repo.mainSha.toLowerCase()))
    return 0;
  const i = repo.mainHistory.findIndex(
    (c) => c.sha.toLowerCase().startsWith(live) || live.startsWith(c.sha.toLowerCase()),
  );
  if (i !== -1) return i;
  // Outside the window: GitHub's direct answer, if it was asked.
  // GitHub's direct placement counts for the site's own word only — a stale
  // deployment record placed exactly is still a stale record.
  if (typeof repo.live.behindBy === "number" && repo.live.source === "site")
    return repo.live.behindBy;
  // Not placed at all — behind by more than we read, or not on main. -1.
  return -1;
}

// ─── Insights ────────────────────────────────────────────────────────────────

/** "chore(ci): one check per change — x (#12)" → "one check per change — x" */
export function campaignKey(title: string): string {
  return title
    .replace(/\s*\(#\d+\)\s*$/, "")
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A check's failure line with what differs per PR removed (commit hashes,
 * counts), so "verify failed on merge 1a2b3c4: test — scripts/test/x.ts (+3
 * files)" on three PRs reads as ONE cause. Null when nothing is left.
 */
export function failureCause(detail: string | null | undefined): string | null {
  if (!detail) return null;
  const s = detail
    .replace(/\b[0-9a-f]{7,40}\b/gi, "")
    .replace(/\(\+\d+ files?\)/g, "")
    .replace(/\(exit \d+\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([:—,.])/g, "$1")
    .trim();
  return s.length >= 6 ? s : null;
}

/** The cause most failures share, if at least two share it. */
export function sharedCause(
  details: (string | null | undefined)[],
): { cause: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const d of details) {
    const c = failureCause(d);
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best: { cause: string; count: number } | null = null;
  // "verify failed on merge" on sixteen PRs says nothing sixteen red dots did
  // not. A cause is evidence only when it names WHERE (a step, a file): the
  // check's line carries a separator before that part.
  for (const cause of [...counts.keys()]) if (!/[:—]/.test(cause)) counts.delete(cause);
  for (const [cause, count] of counts)
    if (count >= 2 && (!best || count > best.count)) best = { cause, count };
  return best;
}

const SHARED_FAILURE_MIN = 3;
const CAMPAIGN_MIN = 3;
const STALE_DAYS = 21;

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function buildInFlight(input: {
  repos: RepoInput[];
  local: LocalBranchInput[];
  machines: MachineInput[];
  gaps?: string[];
  now?: number;
}): InFlight {
  const now = input.now ?? Date.now();
  const items: FlightItem[] = [];
  const insights: Insight[] = [];
  const live: InFlight["live"] = [];
  const openBranches = new Set<string>();
  const staleRecords: string[] = [];
  const unplaced: string[] = [];

  for (const repo of input.repos) {
    const runsChecks = repoRunsChecks(repo);
    for (const pr of repo.pullRequests) {
      openBranches.add(`${repo.repo}#${pr.branch}`);
      const c = classifyPullRequest(pr, runsChecks);
      items.push({
        id: `pr:${repo.repo}#${pr.number}`,
        kind: "pr",
        lane: c.lane,
        reason: c.reason,
        repo: repo.repo,
        projectId: repo.projectId,
        projectName: repo.projectName,
        title: pr.title,
        url: pr.url,
        number: pr.number,
        branch: pr.branch,
        detail: c.detail,
        updatedAt: pr.updatedAt,
        ageDays: ageDays(pr.updatedAt, now),
      });
    }
    const behind = commitsBehind(repo);
    // A deployment RECORD further back than the history we read is not
    // evidence the site is old: a team that moved its deploys off GitHub
    // Actions stops writing records while its sites stay current (seen
    // 2026-11-21: nine sites "behind" on records frozen six days earlier,
    // every one of them serving main). Only the site's own word, or a record
    // close to main, may say "not live". The rest is named as a gap.
    if (behind === -1 && repo.live?.source === "deployment") {
      staleRecords.push(repo.projectName);
      continue;
    }
    // The site names a commit main does not contain — never "behind" on that
    // evidence, because it may be newer work built before its merge.
    if (behind === -1 && repo.live?.behindBy === "unknown") {
      unplaced.push(repo.projectName);
      continue;
    }
    if (behind !== null && behind !== 0 && repo.live) {
      items.push({
        id: `live:${repo.repo}`,
        kind: "undeployed",
        lane: "merged",
        reason: "behind_live",
        repo: repo.repo,
        projectId: repo.projectId,
        projectName: repo.projectName,
        title: repo.mainHistory[0]?.title ?? `${repo.defaultBranch} has moved on`,
        url: repo.live.url,
        count: behind,
        detail:
          behind === -1
            ? `The site runs ${repo.live.sha.slice(0, 7)}, which is older than the last ${repo.mainHistory.length} changes on ${repo.defaultBranch}.`
            : `${repo.live.source === "site" ? "The site says it runs" : "The last production deployment GitHub recorded is"} ${repo.live.sha.slice(0, 7)}; ${repo.defaultBranch} is ${plural(behind, "change")} ahead.`,
        updatedAt: repo.mainHistory[0]?.at ?? null,
        ageDays: ageDays(repo.mainHistory[0]?.at ?? null, now),
      });
    } else if (behind === 0 && repo.live) {
      live.push({
        repo: repo.repo,
        projectName: repo.projectName,
        sha: repo.live.sha,
        url: repo.live.url,
      });
    }
  }

  // Local branches. A branch whose PR is already open is not "only on the
  // laptop" even if a newer commit is unpushed — it is that PR, one push behind.
  const projectByRepoName = new Map(
    input.repos.map((r) => [r.repo.split("/")[1]?.toLowerCase(), r]),
  );
  for (const b of input.local) {
    if (b.unpushed <= 0) continue;
    const repo = projectByRepoName.get(b.repo.toLowerCase());
    const repoSlug = repo?.repo ?? b.repo;
    const hasPr = openBranches.has(`${repoSlug}#${b.branch}`);
    items.push({
      id: `branch:${b.machineId ?? b.machine}:${b.repo}:${b.branch}`,
      kind: "branch",
      lane: "local",
      reason: "unpushed",
      repo: repoSlug,
      projectId: b.projectId ?? repo?.projectId ?? null,
      projectName: repo?.projectName ?? b.repo,
      title: b.subject ?? b.branch,
      url: null,
      branch: b.branch,
      count: b.unpushed,
      machine: b.machine,
      detail: hasPr
        ? `Its pull request is open, but ${plural(b.unpushed, "newer commit")} never left ${b.machine}.`
        : `${plural(b.unpushed, "commit")} ${b.unpushed === 1 ? "exists" : "exist"} only on ${b.machine}.`,
      updatedAt: b.lastCommitAt,
      ageDays: ageDays(b.lastCommitAt, now),
    });
  }

  // 1. Shared failure — the biggest lever there is. N PRs failing in one
  //    repository is almost never N bugs: main moved, or the check broke.
  const failedByRepo = groupBy(
    items.filter((i) => i.lane === "failed" && i.reason === "check_failed"),
    (i) => i.repo,
  );
  for (const [repoSlug, failed] of failedByRepo) {
    if (failed.length < SHARED_FAILURE_MIN) continue;
    const repo = input.repos.find((r) => r.repo === repoSlug);
    const mainRed = repo?.mainChecks === "failure";
    const id = `shared:${repoSlug}`;
    failed.forEach((i) => (i.groupId = id));
    const name = repo?.projectName ?? repoSlug;
    const shared = sharedCause(failed.map((i) => i.detail));
    const evidence = shared
      ? ` ${shared.count} of them stop at the same place: “${shared.cause}”.`
      : "";
    insights.push({
      id,
      kind: "shared_failure",
      headline: mainRed
        ? `${name}: main itself fails its check, so ${failed.length} pull requests fail with it. Fix main once.`
        : `${name}: ${failed.length} pull requests failed their check. That is usually one cause, not ${failed.length}.`,
      because:
        (mainRed
          ? `The newest commit on ${repo?.defaultBranch ?? "main"} is red, and every PR is checked on top of it.`
          : `${failed.length} open PRs in the same repository are red. Fixing what they share unblocks all of them.`) +
        evidence,
      itemIds: failed.map((i) => i.id),
      unblocks: failed.length,
      repo: repoSlug,
      projectId: repo?.projectId ?? null,
      action: repo?.projectId
        ? {
            type: "dispatch",
            projectId: repo.projectId,
            kind: "fix_main",
            label: mainRed ? "Ask an agent to fix main" : "Ask an agent to find the shared cause",
          }
        : { type: "filter", lane: "failed", label: "Show them" },
    });
  }

  // 2. Campaigns — one decision repeated across repositories.
  const prs = items.filter((i) => i.kind === "pr");
  for (const [key, group] of groupBy(prs, (i) => campaignKey(i.title))) {
    const repos = new Set(group.map((i) => i.repo));
    if (repos.size < CAMPAIGN_MIN || key.length < 8) continue;
    const id = `campaign:${key}`;
    group.forEach((i) => (i.groupId ??= id));
    const stuck = group.filter((i) => i.lane === "failed").length;
    insights.push({
      id,
      kind: "campaign",
      headline: `One change, ${repos.size} repositories: “${group[0].title.replace(/\s*\(#\d+\)$/, "")}”.`,
      because: stuck
        ? `${stuck} of the ${group.length} copies failed their check. They share a cause.`
        : `${group.length} pull requests carry the same change; treat them as one.`,
      itemIds: group.map((i) => i.id),
      unblocks: Math.max(1, stuck),
      action: { type: "filter", lane: stuck ? "failed" : "waiting", label: "Show all copies" },
    });
  }

  // 3. Waiting on you.
  const mine = items.filter((i) => i.lane === "you");
  if (mine.length) {
    insights.push({
      id: "you",
      kind: "waiting_on_you",
      headline: `${plural(mine.length, "change")} wait on a decision only you can make.`,
      because: "Drafts, holds and review requests do not move until a person answers.",
      itemIds: mine.map((i) => i.id),
      unblocks: mine.length,
      action: { type: "filter", lane: "you", label: "Decide" },
    });
  }

  // 4. Unsaved work — the only lane where work can be LOST.
  const unsaved = items.filter((i) => i.lane === "local");
  if (unsaved.length) {
    const commits = unsaved.reduce((n, i) => n + (i.count ?? 0), 0);
    const biggest = [...unsaved].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0];
    const machines = [...new Set(unsaved.map((i) => i.machine).filter(Boolean))];
    insights.push({
      id: "unsaved",
      kind: "unsaved",
      headline: `${plural(commits, "commit")} on ${plural(unsaved.length, "branch", "branches")} exist only on ${machines.join(", ") || "one computer"}.`,
      because:
        "Nothing else has a copy. If that machine or its folder goes, the work goes with it.",
      itemIds: unsaved.map((i) => i.id),
      unblocks: unsaved.length,
      projectId: biggest.projectId,
      action: biggest.projectId
        ? {
            type: "dispatch",
            projectId: biggest.projectId,
            kind: "push_branch",
            branch: biggest.branch,
            label: `Push ${biggest.branch}`,
          }
        : { type: "filter", lane: "local", label: "Show them" },
    });
  }

  // 5. Merged but not live.
  const behindItems = items.filter((i) => i.lane === "merged");
  if (behindItems.length) {
    insights.push({
      id: "behind",
      kind: "behind",
      headline: `${plural(behindItems.length, "site")} run${behindItems.length === 1 ? "s" : ""} older code than main.`,
      because: "What was merged has not reached the server yet — merged is not live.",
      itemIds: behindItems.map((i) => i.id),
      unblocks: behindItems.length,
      action: { type: "filter", lane: "merged", label: "Show them" },
    });
  }

  // 6. Ready — nothing left but the merge.
  const ready = items.filter((i) => i.lane === "ready");
  if (ready.length) {
    insights.push({
      id: "ready",
      kind: "ready",
      headline: `${plural(ready.length, "change")} ${ready.length === 1 ? "is" : "are"} green and only need merging.`,
      because: ready.some((i) => i.reason === "no_checks")
        ? "Some of these repositories run no checks, so green means only that nothing objected."
        : "Their checks passed.",
      itemIds: ready.map((i) => i.id),
      unblocks: ready.length,
      action: { type: "filter", lane: "ready", label: "Show them" },
    });
  }

  // 7. Stale — closing is also progress.
  const stale = prs.filter((i) => (i.ageDays ?? 0) >= STALE_DAYS && i.lane !== "you");
  if (stale.length) {
    insights.push({
      id: "stale",
      kind: "stale",
      headline: `${plural(stale.length, "pull request")} ha${stale.length === 1 ? "s" : "ve"} not moved in ${STALE_DAYS}+ days.`,
      because:
        "Old branches drift from main and fail for reasons that no longer matter. Close or refresh them.",
      itemIds: stale.map((i) => i.id),
      unblocks: 0,
      action: { type: "filter", lane: "failed", label: "Review" },
    });
  }

  insights.sort((a, b) => rank(b) - rank(a));

  const counts = Object.fromEntries(LANES.map((l) => [l, 0])) as Record<Lane, number>;
  for (const i of items) counts[i.lane]++;

  return {
    generatedAt: new Date(now).toISOString(),
    items: items.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")),
    insights,
    counts,
    live: live.sort((a, b) => a.projectName.localeCompare(b.projectName)),
    machines: input.machines,
    gaps: [
      ...(input.gaps ?? []),
      ...(staleRecords.length
        ? [
            `${staleRecords.join(", ")}: GitHub's last deployment record is older than the last changes on main. Either deploys stopped, or they no longer record there — the site itself can settle it by publishing /.well-known/fleet-release.json.`,
          ]
        : []),
      ...(unplaced.length
        ? [
            `${unplaced.join(", ")}: the site runs a commit GitHub has never seen (built from a merge that was not published), so whether it is behind cannot be told. Deploy the commit that lands on main to make it checkable.`,
          ]
        : []),
    ],
  };
}

/**
 * Ranking: unblocking many beats unblocking one; losing work beats waiting;
 * a decision only the reader can make beats one a robot will make anyway.
 */
const WEIGHT: Record<InsightKind, number> = {
  shared_failure: 3,
  unsaved: 2.5,
  waiting_on_you: 2,
  campaign: 1.5,
  behind: 1.2,
  ready: 1,
  stale: 0.3,
};
function rank(i: Insight): number {
  return WEIGHT[i.kind] * Math.log2(2 + i.unblocks);
}

function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const arr = m.get(k);
    if (arr) arr.push(x);
    else m.set(k, [x]);
  }
  return m;
}
