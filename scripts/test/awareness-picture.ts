/**
 * R92, R94, R110: one picture, idle line, CI jobs, unexpected PR base.
 * Run: npx tsx scripts/test/awareness-picture.ts
 */
import assert from "node:assert/strict";
import type { WorkEntry, WorkNow } from "../../src/lib/status/work-now";
import { runningWords, pictureOf, fact } from "../../src/lib/awareness/picture";
import { ciJobFromRun, shownCiJobs, unexpectedBase, withCiParts } from "../../src/lib/ci-jobs";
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

const work = (...entries: WorkEntry[]): WorkNow => ({
  machineOn: true,
  lastSeen: null,
  working: entries.filter((e) => e.state === "working"),
  waiting: entries.filter((e) => e.state === "waiting"),
  queued: entries.filter((e) => e.state === "queued"),
  silent: entries.filter((e) => e.state === "silent"),
  idle: entries.filter((e) => e.state === "idle"),
});
const entry = (project: string, state: WorkEntry["state"]): WorkEntry => ({
  id: project,
  state,
  projectKey: project,
  project: project.toUpperCase(),
  title: "Fix the form",
  aiTool: "Codex",
  model: null,
  machine: "Loki Cloud",
  since: "2026-12-23T10:00:00Z",
  line: state === "waiting" ? "Asking for permission" : "Working",
  tab: project,
  href: `/terminal?tab=${project}`,
  outside: false,
});

check("nothing running is said, with what is waiting", () => {
  assert.equal(runningWords(work()), "Nothing is running right now.");
  assert.equal(
    runningWords(work(entry("a", "waiting"), entry("b", "queued"))),
    "Nothing is running right now. In all, 1 waits for you, 1 is queued.",
  );
  assert.match(runningWords(work(entry("a", "working"))), /^Working now: A: Fix the form on Codex/);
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
  assert.equal(unexpectedBase("master"), null);
  const into = (ref: string) =>
    ciJobFromRun("a/b", { id: 1, name: "CI", pull_requests: [{ number: 7, base: { ref } }] }, null)
      ?.baseWarning;
  assert.equal(into("next"), "goes into next, not main");
  assert.equal(into("main"), null);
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

check("a session waiting for an answer is not running", () => {
  const at = (state: WorkEntry["state"]) =>
    pictureOf({ now: new Date(), projects: [], work: work(entry("a", state)), tools: [] });
  assert.equal(at("working").runningAnywhere, true);
  assert.equal(at("waiting").runningAnywhere, false);
  assert.match(at("waiting").idleLine, /1 waits for you/);
});

check("a CI run names the part that failed and a person's own runner", () => {
  const run = { id: 1, name: "CI", status: "completed", conclusion: "failure" };
  const job = ciJobFromRun("a/b", run, "GitHub Actions")!;
  const parts = [
    { name: "unit (1/3)", conclusion: "success", runner_name: "GitHub Actions 1000171517" },
    { name: "unit (2/3)", conclusion: "failure", runner_name: "GitHub Actions 1000171518" },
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
  const picture = (...entries: WorkEntry[]) =>
    pictureOf({
      now: new Date(at),
      projects: [project("a", 9), project("b", 2)],
      work: work(...entries),
      tools: [],
    });
  assert.equal(
    bestNextStep(picture(entry("a", "silent"), entry("b", "waiting")))?.href,
    "/terminal?tab=b",
  );
  assert.match(bestNextStep(picture(entry("a", "silent")))!.title, /^Look at/);
  // Closest to done first, but not where somebody works already.
  assert.equal(bestNextStep(picture())?.href, "/projects/b#prd");
  assert.equal(bestNextStep(picture(entry("b", "working")))?.href, "/projects/a#prd");
  const words = pictureWords(picture(entry("a", "working")), "America/New_York");
  assert.match(words, /Project B: 1 item built, 2 left, next is Dark mode/);
  // On the reader's clock, and nothing a server would say.
  assert.match(words, /since Wed 23 Dec 05:00/);
  assert.doesNotMatch(words, /UTC|\/tmp|\/home/);
  assert.ok(asksForPicture("What's going on?") && asksForPicture("how much quota is left"));
  assert.ok(!asksForPicture("Write a poem about winter"));
});

console.log(`awareness-picture: ${n} checks ok`);
