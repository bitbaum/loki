/**
 * How long each stage of shipping one change takes, read from the records.
 *
 *   npx tsx scripts/ci/pipeline-timeline.ts <pull request number>
 *
 * Every figure is a difference between two timestamps that GitHub or the app
 * itself wrote down; nothing is estimated. A stage whose record is not there
 * (the change is not live yet, a run was cancelled) is printed as "n/a", never
 * guessed. Written 2026-12-14 so the numbers in the article about the pipeline
 * are reproducible by anyone with `gh` and the repository.
 *
 * Stages, in order:
 *   check        the pull request's check: "pending" posted (it started) to
 *                "success" posted (it passed). Both are commit statuses
 *                named forge/verify, written by CI itself.
 *   merge wait   check passed to merged: the merge bridge's slot (it looks every
 *                few minutes) and nothing else.
 *   main CI      CI's own run on the merge commit, which gates the build.
 *   build        the Deploy workflow's run: GitHub builds, publishes the build.
 *   to live      the build is published to the live site serving that commit,
 *                observed by polling /api/health (resolution: the poll interval).
 *
 * Pure functions (stagesFrom) are tested in scripts/test/pipeline-timeline.ts.
 */
import { execFileSync } from "node:child_process";

export type Facts = {
  prCreatedAt: string;
  mergedAt: string | null;
  checkStartedAt: string | null;
  checkPassedAt: string | null;
  /** The merge bridge's own verification on the laptop, if it ran beside GitHub's. */
  laptopVerifyStartedAt: string | null;
  laptopVerifyEndedAt: string | null;
  mainCiStartedAt: string | null;
  mainCiEndedAt: string | null;
  buildStartedAt: string | null;
  buildEndedAt: string | null;
  releaseAt: string | null;
  /** When the live site was first seen serving the merge commit (ISO), if it was. */
  liveAt: string | null;
};

export type Stage = { name: string; seconds: number | null; from: string; to: string };

/** The statuses named forge/verify come from two writers; their descriptions tell them apart. */
export const GITHUB_PENDING = /^GitHub is checking/;
export const GITHUB_PASSED = /^GitHub check passed/;
export const LAPTOP_PENDING = /^verifying merge/;
export const LAPTOP_PASSED = /^verify passed/;

const ms = (iso: string | null) => (iso ? Date.parse(iso) : NaN);
const between = (a: string | null, b: string | null): number | null => {
  const d = (ms(b) - ms(a)) / 1000;
  return Number.isFinite(d) && d >= 0 ? Math.round(d) : null;
};

/** Pure: the stages and their lengths from the timestamps. */
export function stagesFrom(f: Facts): Stage[] {
  return [
    {
      name: "check",
      seconds: between(f.checkStartedAt, f.checkPassedAt),
      from: "check started",
      to: "check passed",
    },
    {
      name: "laptop verify",
      seconds: between(f.laptopVerifyStartedAt, f.laptopVerifyEndedAt),
      from: "bridge started its own verify",
      to: "bridge's own verify ended (duplicate of the check above)",
    },
    {
      name: "merge wait",
      seconds: between(f.checkPassedAt, f.mergedAt),
      from: "check passed",
      to: "merged",
    },
    {
      name: "main CI",
      seconds: between(f.mainCiStartedAt, f.mainCiEndedAt),
      from: "CI on main started",
      to: "CI on main ended",
    },
    {
      name: "build",
      seconds: between(f.buildStartedAt, f.buildEndedAt),
      from: "build started",
      to: "build ended",
    },
    {
      name: "to live",
      seconds: between(f.releaseAt, f.liveAt),
      from: "build published",
      to: "live site serves it",
    },
  ];
}

/** Pure: "9 min 38 s", "47 s", "n/a". */
export function human(seconds: number | null): string {
  if (seconds === null) return "n/a";
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m} min` : `${m} min ${s} s`;
}

/** Pure: opened-to-live, and merge-to-live, when both ends are known. */
export function totals(f: Facts): { openedToMerged: number | null; mergedToLive: number | null } {
  return {
    openedToMerged: between(f.prCreatedAt, f.mergedAt),
    mergedToLive: between(f.mergedAt, f.liveAt),
  };
}

function gh<T>(args: string[]): T {
  return JSON.parse(execFileSync("gh", args, { encoding: "utf8" })) as T;
}

function readFacts(pr: number, repo = "bitbaum/loki"): Facts {
  const view = gh<{
    createdAt: string;
    mergedAt: string | null;
    headRefOid: string;
    mergeCommit: { oid: string } | null;
  }>(["pr", "view", String(pr), "-R", repo, "--json", "createdAt,mergedAt,headRefOid,mergeCommit"]);
  const mergeSha = view.mergeCommit?.oid ?? null;

  const statuses = gh<
    Array<{ context: string; state: string; created_at: string; description: string }>
  >(["api", `/repos/${repo}/commits/${view.headRefOid}/statuses?per_page=100`]).filter(
    (s) => s.context === "forge/verify",
  );
  const first = (state: string, desc: RegExp) =>
    statuses
      .filter((s) => s.state === state && desc.test(s.description))
      .map((s) => s.created_at)
      .sort()[0] ?? null;

  type Run = {
    name: string;
    event: string;
    status: string;
    conclusion: string | null;
    run_started_at: string;
    updated_at: string;
  };
  const runs = mergeSha
    ? gh<{ workflow_runs: Run[] }>([
        "api",
        `/repos/${repo}/actions/runs?head_sha=${mergeSha}&per_page=30`,
      ]).workflow_runs
    : [];
  const pick = (name: string, event?: string) =>
    runs
      .filter((r) => r.name === name && (!event || r.event === event) && r.status === "completed")
      .sort((a, b) => a.run_started_at.localeCompare(b.run_started_at))
      .at(-1);
  const ci = pick("CI", "push");
  const build = pick("Deploy");

  let releaseAt: string | null = null;
  if (mergeSha) {
    try {
      releaseAt = gh<{ publishedAt: string }>([
        "release",
        "view",
        `build-${mergeSha.slice(0, 12)}`,
        "-R",
        repo,
        "--json",
        "publishedAt",
      ]).publishedAt;
    } catch {
      releaseAt = null;
    }
  }

  return {
    prCreatedAt: view.createdAt,
    mergedAt: view.mergedAt,
    checkStartedAt: first("pending", GITHUB_PENDING),
    checkPassedAt: first("success", GITHUB_PASSED),
    laptopVerifyStartedAt: first("pending", LAPTOP_PENDING),
    laptopVerifyEndedAt: first("success", LAPTOP_PASSED),
    mainCiStartedAt: ci?.run_started_at ?? null,
    mainCiEndedAt: ci?.updated_at ?? null,
    buildStartedAt: build?.run_started_at ?? null,
    buildEndedAt: build?.updated_at ?? null,
    releaseAt,
    liveAt: null,
  };
}

async function main() {
  const pr = Number(process.argv[2]);
  const liveArg = process.argv.find((a) => a.startsWith("--live-at="))?.slice("--live-at=".length);
  if (!Number.isInteger(pr)) {
    console.error("usage: pipeline-timeline.ts <pull request number> [--live-at=<ISO time>]");
    process.exit(2);
  }
  const facts = { ...readFacts(pr), liveAt: liveArg ?? null };
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(facts, null, 2));
    return;
  }
  console.log(`pull request #${pr}`);
  for (const s of stagesFrom(facts)) {
    console.log(`  ${s.name.padEnd(11)} ${human(s.seconds).padStart(10)}   ${s.from} -> ${s.to}`);
  }
  const t = totals(facts);
  console.log(`  opened to merged ${human(t.openedToMerged)}`);
  console.log(`  merged to live   ${human(t.mergedToLive)}`);
  console.log(
    "  (a stage shows n/a when its record is missing; pass --live-at=<ISO> with the time the live site was first seen on the new build)",
  );
}

if (process.argv[1]?.endsWith("scripts/ci/pipeline-timeline.ts")) void main();
