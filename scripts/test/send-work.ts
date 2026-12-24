// Work that changes machines takes along what was never committed (R907): it
// is on a branch of the project's own repository, the folder is as it was, and
// a repository cannot decide what this machine runs or where it pushes.
// Run: npx tsx scripts/test/send-work.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sendWork } from "@/lib/agent-execution/send-work";
import { isHandoffBranch } from "@/lib/handoff/branch";
import { validateCommand } from "../../desktop/src/main/command-validator";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "loki-send-test-"));
const origin = path.join(root, "origin.git");
const dir = path.join(root, "work");
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-C", cwd, ...args],
    { encoding: "utf8" },
  ).trim();
const send = (branch: string, over: { gitUrl?: string | null } = {}) =>
  sendWork({
    tab: "shop~1",
    dir,
    branch,
    source: { gitUrl: over.gitUrl === undefined ? origin : over.gitUrl, token: null },
    allowUrl: (url) => url === origin,
  });

async function main() {
  fs.mkdirSync(origin);
  fs.mkdirSync(dir);
  git(origin, "init", "-q", "--bare", "-b", "main");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "remote", "add", "origin", origin);
  fs.writeFileSync(path.join(dir, "a.txt"), "one\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "first");
  git(dir, "push", "-q", "-u", "origin", "main");
  git(dir, "checkout", "-qb", "fix");
  fs.writeFileSync(path.join(dir, "a.txt"), "two\n");
  git(dir, "commit", "-qam", "a commit nobody pushed");
  fs.writeFileSync(path.join(dir, "a.txt"), "three\n");
  fs.writeFileSync(path.join(dir, "new.txt"), "new\n");
  const before = git(dir, "status", "--porcelain");

  // What the session could write decides nothing.
  const ran = path.join(root, "ran");
  const hook = path.join(dir, ".git", "hooks", "pre-push");
  fs.writeFileSync(hook, `#!/bin/sh\ntouch ${ran}\n`, { mode: 0o755 });
  git(dir, "config", "diff.external", `touch ${ran}`);
  git(dir, "config", "core.sshCommand", `touch ${ran}`);
  git(dir, "config", `url.${path.join(root, "elsewhere")}.insteadOf`, origin);

  const sent = await send("loki/continue/shop-1");
  assert.deepEqual(sent, { ok: true, branch: "loki/continue/shop-1", files: 2 });
  assert.equal(git(origin, "show", "loki/continue/shop-1:a.txt"), "three");
  assert.equal(git(origin, "show", "loki/continue/shop-1:new.txt"), "new");
  assert.match(git(origin, "log", "--format=%s", "loki/continue/shop-1"), /nobody pushed/);
  assert.equal(git(dir, "status", "--porcelain"), before, "the folder is as it was");
  assert.ok(!fs.existsSync(ran), "no command of the repository ran");

  // Never over what is there, never another branch, never another address.
  fs.writeFileSync(path.join(dir, "a.txt"), "other history\n");
  const clean = path.join(root, "other");
  git(root, "clone", "-q", origin, clean);
  git(clean, "checkout", "-q", "--orphan", "x");
  fs.writeFileSync(path.join(clean, "z.txt"), "z\n");
  git(clean, "add", "-A");
  git(clean, "commit", "-qm", "theirs");
  git(clean, "push", "-q", "origin", "x:refs/heads/loki/continue/taken");
  assert.equal((await send("loki/continue/taken")).ok, false, "no force");
  for (const branch of ["main", "loki/continue/../main", "loki/continue/", "loki/continue/A"])
    assert.equal(isHandoffBranch(branch), false, branch);
  assert.equal((await send("main")).ok, false);
  assert.equal((await send("loki/continue/b", { gitUrl: "ext::sh -c x" })).ok, false);
  assert.equal((await send("loki/continue/b", { gitUrl: null })).ok, false);

  // A key in the changes stays on this computer, and so does a frozen remote's work.
  fs.writeFileSync(path.join(dir, "key.txt"), `ghp_${"a1".repeat(18)}\n`);
  const key = await send("loki/continue/key");
  assert.ok(!key.ok && /looks like a key/.test(key.why));
  assert.equal(git(origin, "branch", "--list", "loki/continue/key"), "");
  fs.rmSync(path.join(dir, "key.txt"));
  git(dir, "config", "remote.origin.pushurl", "no-push://frozen");
  const frozen = await send("loki/continue/frozen");
  assert.ok(!frozen.ok && /switched off/.test(frozen.why));

  const command = (payload: Record<string, unknown>) => {
    const v = validateCommand({ type: "close_tab", payload });
    assert.ok(v.ok && v.command.type === "close_tab");
    return v.command.payload;
  };
  assert.deepEqual(command({ tab: "a", sendTo: "loki/continue/a-1" }), {
    tab: "a",
    sendTo: "loki/continue/a-1",
  });
  assert.deepEqual(command({ tab: "a", sendTo: "main" }), { tab: "a" });
}

main()
  .then(() => console.log("send-work: ok"))
  .finally(() => fs.rmSync(root, { recursive: true, force: true }));
