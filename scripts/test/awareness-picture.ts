/**
 * R92, R94, R110: one picture, idle line, CI jobs, unexpected PR base.
 * Run: npx tsx scripts/test/awareness-picture.ts
 */
import assert from "node:assert/strict";
import { idleLine, isLiveWork, pictureOf, fact } from "../../src/lib/awareness/picture";
import { idleWords } from "../../src/lib/awareness/compute-now";
import {
  ciJobFromRun,
  liveCiCount,
  shownCiJobs,
  unexpectedBase,
  withCiParts,
} from "../../src/lib/ci-jobs";
import { failedTestsIn, failedWords } from "../../src/lib/ci-failed-tests";
import { toolUseLine } from "../../src/lib/machines/tool-use";
import { asksForPicture, bestNextStep, pictureWords } from "../../src/lib/awareness/next-step";
import { snapshotWorktree } from "../../src/lib/session-snapshot";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

check("nothing running is said, with what is waiting", () => {
  assert.equal(idleLine(0, []), "Nothing is running anywhere.");
  assert.match(idleLine(0, ["hold label"]), /1 session is waiting/);
  assert.match(idleLine(2, []), /2 jobs are running/);
});

check("an unread fact is unknown, never guessed", () => {
  const f = fact<string[]>(null, "PRD", null, "not read");
  assert.equal(f.value, null);
  assert.equal(f.unknownWhy, "not read");
});

check("a CI run names the PR and the runner", () => {
  const job = ciJobFromRun(
    "bitbaum/loki",
    {
      id: 9,
      name: "CI",
      status: "in_progress",
      pull_requests: [{ number: 1885 }],
      run_started_at: "2026-12-21T16:00:00Z",
    },
    "GitHub Actions",
  );
  assert.equal(job?.pr, 1885);
  assert.equal(job?.runner, "GitHub Actions");
});

check("a PR against next is flagged", () => {
  assert.match(unexpectedBase("next") ?? "", /next/);
  assert.equal(unexpectedBase("main"), null);
});

check("a snapshot copies uncommitted files to persistent storage", () => {
  const dir = mkdtempSync(join(tmpdir(), "loki-snap-"));
  execFileSync("git", ["init"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "t@t"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "t"], { cwd: dir });
  writeFileSync(join(dir, "a.txt"), "one");
  execFileSync("git", ["add", "a.txt"], { cwd: dir });
  execFileSync("git", ["commit", "-m", "a"], { cwd: dir });
  writeFileSync(join(dir, "b.txt"), "two");
  process.env.LOKI_SNAPSHOT_ROOT = mkdtempSync(join(tmpdir(), "loki-snap-root-"));
  mkdirSync(process.env.LOKI_SNAPSHOT_ROOT, { recursive: true });
  const snap = snapshotWorktree("loki", dir);
  assert.equal(snap.ok, true);
  if (snap.ok) assert.ok(snap.files.includes("b.txt"));
});

check("the picture joins sessions and says when nothing runs", () => {
  const p = pictureOf({
    now: new Date("2026-12-22T12:00:00Z"),
    projects: [],
    sessions: [],
    tools: [],
    waiting: ["usage limit until Thu"],
  });
  assert.equal(p.runningAnywhere, false);
  assert.match(p.idleLine, /Nothing is running anywhere/);
});

check("a session waiting for an answer is not running", () => {
  const session = { id: "a", project: "loki", tool: null, model: null, effort: null };
  const at = (state: string) =>
    pictureOf({
      now: new Date("2026-12-22T12:00:00Z"),
      projects: [],
      sessions: [{ ...session, machine: "cloud", state, readAt: null }],
      tools: [],
      waiting: state === "waiting" ? ["loki: waiting for your answer"] : [],
    });
  assert.equal(at("working").runningAnywhere, true);
  assert.equal(at("waiting").runningAnywhere, false);
  assert.match(at("waiting").idleLine, /1 session is waiting/);
});

check("GitHub's checks count as something running", () => {
  const quiet = { idleLine: idleLine(0, ["x"]) };
  assert.equal(idleWords(quiet, { live: 0, read: true }), quiet.idleLine);
  assert.equal(
    idleWords(quiet, { live: 2, read: true }),
    "No AI tool is working. 2 checks run on GitHub.",
  );
  assert.doesNotMatch(idleWords(quiet, { live: 0, read: false }), /Nothing is running anywhere/);
});

check("a CI run names the part that failed and a person's own runner", () => {
  const run = { id: 1, name: "CI", status: "completed", conclusion: "failure" };
  const job = ciJobFromRun("a/b", run, "GitHub Actions")!;
  const parts = [
    { name: "unit (1/3)", conclusion: "success", runner_name: "GitHub Actions 1000184517" },
    { name: "unit (2/3)", conclusion: "failure", runner_name: "GitHub Actions 1000184518" },
  ];
  assert.deepEqual(withCiParts(job, parts).failed, ["unit (2/3)"]);
  assert.equal(withCiParts(job, parts).runner, "GitHub Actions");
  assert.equal(withCiParts(job, [{ name: "x", runner_name: "bitbaum-1" }]).runner, "bitbaum-1");
  const old = { ...job, id: 2, startedAt: "2026-12-22T10:00:00Z" };
  const live = { ...job, id: 3, conclusion: null, startedAt: "2026-12-22T09:00:00Z" };
  assert.deepEqual(
    shownCiJobs([old, live]).map((j) => j.id),
    [3, 2],
  );
  assert.equal(liveCiCount([old, live]), 1);
});

check("the tests that failed are read from the job's log, by name", () => {
  const at = "2026-12-23T01:02:03.1234567Z ";
  const log = [
    `${at}✓ lane-admission`,
    `${at}\u001b[31m✗ flags-registry\u001b[0m`,
    `${at}      ✗ a step inside it`,
    `${at}✗ failed: flags-registry.ts`,
    `${at}not ok 3 - saves the draft`,
    `${at}--- FAIL: TestMove (0.02s)`,
    `${at}FAILED tests/test_a.py::test_b - AssertionError`,
    `${at} FAIL  src/a.test.ts > cart > adds 12ms`,
  ].join("\n");
  assert.deepEqual(failedTestsIn(log), [
    "flags-registry",
    "saves the draft",
    "TestMove",
    "tests/test_a.py::test_b",
    "src/a.test.ts > cart > adds",
  ]);
  assert.equal(failedWords("unit (1/3)", ["a", "b"]), "unit (1/3): a, b");
  assert.equal(failedWords("unit", ["a", "b", "c", "d", "e"]), "unit: a, b, c, d and 1 more");
  assert.equal(failedWords("unit", []), "unit");
});

check("each AI tool works, waits or is idle", () => {
  const s = (aiTool: string, state: string) => ({ aiTool, state });
  const all = [s("Codex", "working"), s("Codex", "idle"), s("Claude Code", "waiting")];
  assert.equal(toolUseLine("Codex", all), "Working in 1 session");
  assert.equal(toolUseLine("Claude Code", all), "Waiting for you in 1 session");
  assert.equal(toolUseLine("Codex", [s("Codex", "idle")]), "Idle, 1 session open");
  assert.equal(toolUseLine("Gemini", all), "Idle");
});

check("the best next step: an answer, then a quiet session, then new work", () => {
  const at = "2026-12-23T10:00:00Z";
  const session = (project: string, state: string) => ({
    id: project,
    project,
    tool: "codex",
    model: null,
    effort: null,
    machine: "cloud",
    state,
    readAt: at,
    title: "Fix the form",
    href: `/terminal?tab=${project}`,
  });
  const project = (key: string, left: number) => ({
    key,
    done: fact(["R1"], "PRD", at, ""),
    left: fact(
      Array.from({ length: left }, (_, i) => `R${i + 2}`),
      "PRD",
      at,
      "",
    ),
    href: `/projects/${key}#prd`,
    next: { id: "R2", title: "Dark mode" },
  });
  const picture = (sessions: ReturnType<typeof session>[]) =>
    pictureOf({
      now: new Date(at),
      projects: [project("a", 9), project("b", 2)],
      sessions,
      tools: [],
      waiting: [],
    });
  assert.equal(
    bestNextStep(picture([session("a", "stalled"), session("b", "waiting")]))?.href,
    "/terminal?tab=b",
  );
  assert.match(bestNextStep(picture([session("a", "stalled")]))!.title, /^Look at/);
  // Closest to done first, but not where somebody works already.
  assert.equal(bestNextStep(picture([]))?.href, "/projects/b#prd");
  assert.equal(bestNextStep(picture([session("b", "working")]))?.href, "/projects/a#prd");
  const words = pictureWords(picture([session("a", "working")]));
  assert.match(words, /Project b: 1 item built, 2 left, next is R2 Dark mode/);
  assert.ok(asksForPicture("What's going on?") && asksForPicture("how much quota is left"));
  assert.ok(!asksForPicture("Write a poem about winter"));
});

check("an ended session is not live work; one that runs outside Loki is", () => {
  const row = { tab: "loki", liveness: "live_pty", state: "working", origin: "loki_pty" };
  assert.equal(isLiveWork(row), true);
  assert.equal(isLiveWork({ ...row, liveness: "ended_resumable", state: "waiting" }), false);
  assert.equal(isLiveWork({ ...row, liveness: "waiting_start", state: "queued" }), false);
  // Started in a person's own terminal: no tab here, filed with the ended.
  const own = { tab: null, liveness: "ended_resumable", origin: "hook_reported" };
  assert.equal(isLiveWork({ ...own, state: "working" }), true);
  assert.equal(isLiveWork({ ...own, state: "done" }), false);
  assert.equal(isLiveWork({ ...own, origin: "loki_pty", state: "working" }), false);
});

console.log(`awareness-picture: ${n} checks ok`);
