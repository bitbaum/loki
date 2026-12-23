/**
 * The copy made before a stop holds every uncommitted file (R67).
 * Run: npx tsx scripts/test/session-snapshot.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stoppedLaneSentence } from "@/lib/agent-execution/box-watch";
import { isTemporaryFolder } from "@/lib/agent-execution/folder-storage";
import { resumeAfterEndPrompt } from "@/lib/session-end";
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

// A stop says "kept" only when the copy was made (R67).
assert.match(
  stoppedLaneSentence({ why: "over-memory", filesKept: true }),
  /files and its conversation are kept/,
);
assert.match(
  stoppedLaneSentence({ why: "over-memory", filesKept: false }),
  /could not copy its uncommitted files/,
);
assert.equal(snapshotWorktree("heidi", path.join(root, "gone")).ok, false);
// Every stop Loki makes copies first, then ends the processes.
const watch = fs.readFileSync("desktop/src/main/box-watch.ts", "utf8");
const stopBox = watch.slice(watch.indexOf("async function stopBox("));
assert.ok(stopBox.indexOf("snapshotWorktree(") < stopBox.indexOf("process.kill("));
const runner = fs.readFileSync("scripts/box-runner.ts", "utf8");
const drain = runner.slice(runner.indexOf("const shutdown ="));
assert.ok(drain.indexOf("snapshotWorktree(") < drain.indexOf("process.exit("));
// The folder itself: one that can be gone after a restart is said at the start.
const look = { real: (p: string) => p, type: () => 0xef53 };
assert.equal(isTemporaryFolder("/tmp/work", look), true);
assert.equal(isTemporaryFolder("/tmpfiles/work", look), false);
assert.equal(isTemporaryFolder("/home/box/.loki/worktrees/a", look), false);
assert.equal(isTemporaryFolder("/home/box/x", { ...look, type: () => 0x01021994 }), true, "tmpfs");

// Resumed after a stop that lost files: from its own log, and it says what
// it could not bring back. With a copy: from the copy.
const stopped = { why: "over-memory", folder: "/home/box/w/1", provider: "codex" } as const;
const lost = resumeAfterEndPrompt({ ...stopped, filesKept: false });
assert.match(lost, /own log \(~\/\.codex\/sessions\/.*rollout-.*\): write again what is missing/);
assert.match(lost, /say which files you could not bring back/);
const copied = resumeAfterEndPrompt({ ...stopped, filesKept: true, snapshotDir: "/s/1" });
assert.match(copied, /copy of its uncommitted files is in \/s\/1/);
assert.doesNotMatch(copied, /own log/);

fs.rmSync(root, { recursive: true, force: true });
console.log("session-snapshot: ok");
