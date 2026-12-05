/**
 * Drafts for folder previews (src/lib/previews/draft.ts): the paths are safe,
 * and the three git moves do what the design says against a real repository —
 * Publish fast-forwards live and tags it, Discard leaves live untouched.
 *
 * Run: npx tsx scripts/test/preview-draft.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = mkdtempSync(path.join(tmpdir(), "draft-test-"));
process.env.LOKI_PREVIEWS_ROOT = root;
import {
  draftBranch,
  draftDirFor,
  draftGit,
  draftPath,
  isDraftId,
  publishedTag,
} from "@/lib/previews/draft";

let n = 0;
const ok = (c: boolean, l: string) => {
  assert.ok(c, l);
  n++;
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();
const run = (cwd: string, cmds: string[][]) => cmds.forEach(([, ...a]) => git(cwd, ...a));

const ID = "11111111-2222-4333-8444-555555555555";
ok(isDraftId(ID) && !isDraftId("../../etc") && !isDraftId("abc"), "only a uuid names a draft");
ok(
  draftDirFor("francesco", "../x") === null && draftDirFor("../x", ID) === null,
  "no traversal in the slug or id",
);
ok(
  draftDirFor("francesco", ID) === path.join(root, ".drafts", "francesco", ID),
  "a hidden worktree beside the folder",
);
ok(
  !/^[a-z0-9]/.test(path.relative(root, draftDirFor("francesco", ID)!)),
  "which is never itself a preview slug",
);
ok(
  draftPath("francesco", ID) === `/p/francesco/_loki/draft/${ID}/index.html`,
  "served at /_loki/draft/<id>/",
);
ok(
  draftBranch(ID) === `draft/${ID}` && publishedTag(ID) === `published/${ID}`,
  "branch and tag names",
);

function makeFolder(slug: string) {
  const dir = path.join(root, slug);
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(path.join(dir, "index.html"), "<p>live</p>");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "live");
  return dir;
}

// Publish.
{
  const folder = makeFolder("a");
  const dd = draftDirFor("a", ID)!;
  mkdirSync(path.dirname(dd), { recursive: true });
  const g = draftGit(folder, dd, ID);
  run(folder, g.create);
  writeFileSync(path.join(dd, "index.html"), "<p>draft</p>");
  git(dd, "add", "-A");
  git(dd, "commit", "-qm", "the change");
  ok(
    readFileSync(path.join(folder, "index.html"), "utf8") === "<p>live</p>",
    "while a draft exists the live folder is unchanged",
  );
  run(folder, g.publish);
  ok(
    readFileSync(path.join(folder, "index.html"), "utf8") === "<p>draft</p>",
    "Publish puts it on the live folder",
  );
  ok(git(folder, "tag", "--list", publishedTag(ID)) === publishedTag(ID), "and tags it");
  ok(
    !existsSync(dd) && !git(folder, "branch", "--list", draftBranch(ID)),
    "the worktree and branch are gone",
  );
  git(folder, "revert", "--no-edit", "HEAD");
  ok(
    readFileSync(path.join(folder, "index.html"), "utf8") === "<p>live</p>",
    "undo is one git revert",
  );
}
// Discard.
{
  const folder = makeFolder("b");
  const dd = draftDirFor("b", ID)!;
  mkdirSync(path.dirname(dd), { recursive: true });
  const g = draftGit(folder, dd, ID);
  run(folder, g.create);
  writeFileSync(path.join(dd, "index.html"), "<p>nope</p>");
  git(dd, "add", "-A");
  git(dd, "commit", "-qm", "unwanted");
  const before = git(folder, "rev-parse", "HEAD");
  run(folder, g.discard);
  ok(
    git(folder, "rev-parse", "HEAD") === before &&
      readFileSync(path.join(folder, "index.html"), "utf8") === "<p>live</p>",
    "Discard leaves live untouched",
  );
  ok(!existsSync(dd) && !git(folder, "branch", "--list", draftBranch(ID)), "and removes the draft");
}
rmSync(root, { recursive: true, force: true });
console.log(`✓ preview-draft: ${n} checks passed`);
