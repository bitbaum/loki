/**
 * The copy made before a stop holds every uncommitted file (R67).
 * Run: npx tsx scripts/test/session-snapshot.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { snapshotWorktree } from "@/lib/session-snapshot";

for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) {
  delete process.env[k];
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), "loki-snap-"));
process.env.LOKI_SNAPSHOT_ROOT = path.join(root, "snapshots");
const repo = path.join(root, "repo");
fs.mkdirSync(repo);
const git = (...args: string[]) =>
  execFileSync("git", ["-C", repo, "-c", "core.hooksPath=/dev/null", ...args]);
git("init", "-q");
fs.writeFileSync(path.join(repo, "old name.ts"), "export const a = 1;\n");
git("add", "-A");
git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
git("mv", "old name.ts", "new name.ts");
fs.mkdirSync(path.join(repo, "fresh", "deep"), { recursive: true });
fs.writeFileSync(path.join(repo, "fresh", "deep", "note.md"), "x\n");

const got = snapshotWorktree("heidi", repo);
assert.ok(got.ok, got.ok ? "" : got.reason);
assert.deepEqual([...got.files].sort(), ["fresh/deep/note.md", "new name.ts"]);
fs.rmSync(root, { recursive: true, force: true });
console.log("session-snapshot: ok");
