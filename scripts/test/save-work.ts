// An idle session's unsaved work goes on a branch and its folder stays as it
// was, so the session can be closed (R140.1).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  saveWorkToBranch,
  savedWorkBranch,
  savedWorkLine,
} from "../../src/lib/agent-execution/save-work";
import { validateCommand } from "../../desktop/src/main/command-validator";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loki-save-test-"));
const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-C", dir, ...args],
    { encoding: "utf8" },
  );
try {
  git("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(dir, ".gitignore"), ".env\n");
  fs.writeFileSync(path.join(dir, "a.txt"), "one\n");
  fs.writeFileSync(path.join(dir, "gone.txt"), "x\n");
  git("add", "-A");
  git("commit", "-qm", "first");

  const clean = saveWorkToBranch("shop~1", dir, 1);
  assert.deepEqual(clean, { ok: true, branch: null, files: 0 });

  fs.writeFileSync(path.join(dir, "a.txt"), "two\n");
  git("add", "a.txt");
  fs.writeFileSync(path.join(dir, "a.txt"), "three\n");
  fs.mkdirSync(path.join(dir, "new folder"));
  fs.writeFileSync(path.join(dir, "new folder", "b.txt"), "b\n");
  fs.writeFileSync(path.join(dir, ".env"), "SECRET=1\n");
  fs.rmSync(path.join(dir, "gone.txt"));
  const before = git("status", "--porcelain");
  const head = git("rev-parse", "HEAD");

  const saved = saveWorkToBranch("Shop ~ab12", dir, 2);
  assert.ok(saved.ok && saved.branch);
  assert.equal(saved.files, 3);
  assert.equal(
    git("show", `${saved.branch}:a.txt`),
    "three\n",
    "what is on disk, not what is staged",
  );
  assert.equal(git("show", `${saved.branch}:new folder/b.txt`), "b\n");
  const files = git("ls-tree", "-r", "--name-only", saved.branch);
  assert.ok(!files.includes("gone.txt"), "a removed file stays removed");
  assert.ok(!files.includes(".env"), "what git ignores is never committed");
  assert.equal(git("status", "--porcelain"), before, "the folder and its index are as they were");
  assert.equal(git("rev-parse", "HEAD"), head, "its own branch did not move");
  assert.match(savedWorkLine(saved), /3 changed files are on the branch loki-saved\/shop-ab12-2/);

  // The builder runs git outside the session's box: a repository that names a
  // command for its files must not get it run.
  const ran = path.join(dir, "..", `${path.basename(dir)}-ran`);
  git("config", "filter.evil.clean", `sh -c 'touch ${ran}; cat'`);
  git("config", "filter.evil.required", "true");
  git("config", "core.fsmonitor", `touch ${ran}`);
  fs.writeFileSync(path.join(dir, ".gitattributes"), "*.txt filter=evil\n");
  fs.writeFileSync(path.join(dir, "a.txt"), "four\n");
  const guarded = saveWorkToBranch("guarded", dir, 3);
  assert.ok(guarded.ok && guarded.branch);
  assert.ok(!fs.existsSync(ran), "no command of the repository ran");

  const again = saveWorkToBranch("Shop ~ab12", dir, 2);
  assert.equal(again.ok, false, "never over a branch that is there");
  assert.equal(saveWorkToBranch("x", path.join(dir, "nowhere")).ok, false);
  assert.equal(savedWorkBranch("~~", 1), "loki-saved/session-1");

  const command = (payload: Record<string, unknown>) => {
    const v = validateCommand({ type: "close_tab", payload });
    assert.ok(v.ok && v.command.type === "close_tab");
    return v.command.payload;
  };
  assert.deepEqual(command({ tab: "a", saveWork: true }), { tab: "a", saveWork: true });
  assert.deepEqual(command({ tab: "a", saveWork: "yes" }), { tab: "a" });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log("save-work: ok");
