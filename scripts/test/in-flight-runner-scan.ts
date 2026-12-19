import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { readLocalGitState } from "../../desktop/src/main/git-state";

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "loki-flight-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

  try {
    git("init", "-q", "-b", "main");
    git(
      "-c",
      "user.name=Loki fixture",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-qm",
      "Local test change",
    );
    const projects = [{ tab: "fixture", dir }];
    assert.equal(
      readLocalGitState(projects),
      null,
      "the heartbeat does not wait for its first scan",
    );
    let state = null;
    for (let attempt = 0; attempt < 100 && !state; attempt++) {
      await setTimeout(25);
      state = readLocalGitState(projects);
    }
    assert.ok(state, "the next heartbeat can reuse the completed scan");
    assert.deepEqual(
      state.repos[0]?.branches.map(({ branch, unpushed }) => [branch, unpushed]),
      [["main", 1]],
    );
    assert.equal(readLocalGitState(projects), state, "a new heartbeat reuses the cached scan");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
void main().then(() => console.log("in-flight-runner-scan: passed"));
