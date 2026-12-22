/**
 * An open session says what it is (R134-13.17): its folder and branch in the
 * header, and the access it was started with, kept through a restart.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { branchOf } from "../../desktop/src/main/git-branch";
import { sanitizePaneSessionFacts } from "@/db/schema/runtime-snapshots";
import { buildSessionIndex } from "@/lib/session-index";
import { sessionPlace, sessionWhereLine } from "@/lib/session-place";

assert.equal(sessionPlace("/home/ubuntu/dev/loki"), "~/dev/loki");
assert.equal(sessionPlace("/Users/anna/loki"), "~/loki");
assert.equal(sessionPlace("/root"), "~");
assert.equal(sessionPlace("/rooted/x"), "/rooted/x");
assert.equal(sessionPlace(" "), null);
assert.equal(
  sessionWhereLine({
    tool: "Claude",
    machine: "Loki Cloud",
    folder: "/home/u/dev/loki",
    branch: "feat/x",
  }),
  "Claude · Loki Cloud · ~/dev/loki · branch feat/x",
);
assert.equal(
  sessionWhereLine({ tool: null, machine: "Loki Cloud", folder: null, branch: null }),
  "Loki Cloud",
);

const tmp = mkdtempSync(join(tmpdir(), "loki-branch-"));
try {
  const repo = join(tmp, "repo");
  mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: repo,
      stdio: "ignore",
    });
  git("init", "-b", "main");
  writeFileSync(join(repo, "a"), "a");
  git("add", ".");
  git("commit", "-m", "a");
  git("worktree", "add", "-b", "feat/side", join(tmp, "side"));
  assert.equal(branchOf(repo), "main");
  assert.equal(branchOf(join(tmp, "side")), "feat/side", "a worktree has its own branch");
  assert.equal(branchOf(tmp), null);
  assert.equal(branchOf(null), null);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const facts = sanitizePaneSessionFacts({ branch: "feat/side", permission: "full" });
assert.deepEqual(facts, { branch: "feat/side", permission: "full" });
assert.deepEqual(sanitizePaneSessionFacts({ branch: "a\nb", permission: "root" }), {});

const now = Date.parse("2026-12-22T12:00:00Z");
const [row] = buildSessionIndex({
  snapshots: [
    {
      channel: "cloud",
      observedAt: new Date(now),
      openTabs: ["loki"],
      panes: [{ tab: "loki", paneIndex: 0, agentCli: "claude", cwd: "/home/u/loki", ...facts }],
    },
  ],
  runs: [],
  hookSessions: [],
  now,
});
assert.equal(row?.branch, "feat/side");
assert.equal(row?.permission, "full");
console.log("session-details: ok");
