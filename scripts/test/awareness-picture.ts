/**
 * R92, R94, R110: one picture, idle line, CI jobs, unexpected PR base.
 * Run: npx tsx scripts/test/awareness-picture.ts
 */
import assert from "node:assert/strict";
import { idleLine, pictureOf, fact } from "../../src/lib/awareness/picture";
import { ciJobFromRun, unexpectedBase } from "../../src/lib/ci-jobs";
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

console.log(`awareness-picture: ${n} checks ok`);
