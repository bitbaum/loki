/**
 * "Existing worktree" lists the project's copies that are on the machine's
 * disk, with their branch (R134-14).
 *
 * Run: npx tsx scripts/test/kept-worktrees.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launchWorktrees } from "@/lib/agents/launch-options";

for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) {
  delete process.env[k];
}

async function main() {
  const { keptWorktrees } = await import("../../desktop/src/main/kept-worktrees");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "loki-kept-"));
  const folder = path.join(root, "heidi-0a1b2c3d", "0a1b2c3d");
  fs.mkdirSync(folder, { recursive: true });
  const git = (...args: string[]) => execFileSync("git", ["-C", folder, ...args]);
  git("init", "-q", "-b", "fc/drills");
  git(
    "-c",
    "user.email=t@t",
    "-c",
    "user.name=t",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "init",
  );
  fs.mkdirSync(path.join(root, "heidi", "not-a-worktree"), { recursive: true });

  const found = await keptWorktrees(Date.now(), root);
  assert.deepEqual(
    found.map((w) => [w.folder, w.dir, w.branch]),
    [[folder, "heidi-0a1b2c3d", "fc/drills"]],
  );

  assert.match(found[0]!.commit!, /^[0-9a-f]{7,} init$/, "with its last commit");

  const disk = found.map((w) => ({ ...w, machine: "cloud" }));
  const listed = launchWorktrees([], disk, ["Heidi", "loki"]);
  assert.deepEqual(
    listed.map((w) => [w.project, w.machineId, w.branch]),
    [["Heidi", "cloud", "fc/drills"]],
    "a copy no session record names is still offered",
  );
  const live = launchWorktrees(
    [
      {
        projectKey: "Heidi",
        machine: "cloud",
        folder,
        title: "drills",
        liveness: "live_pty",
        lastActivityAt: null,
      },
    ],
    disk,
    ["Heidi"],
  );
  assert.equal(live.length, 0, "a copy a live session uses is not offered");
  fs.rmSync(root, { recursive: true, force: true });
  console.log("kept-worktrees: ok");
}

void main();
