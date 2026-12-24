// A folder site's history on its way to the person's own GitHub (PRD R945):
// what leaves, what stays, and where the token is and is not. Real git, on a
// real folder, pushed to a repository on this disk. No network, no database.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  prepareExport,
  pushExport,
  repoForExport,
  type GitRun,
} from "../../src/lib/previews/export-copy";
import type { Gh } from "../../src/lib/sites/own-repo";

const TOKEN = "gho_not_a_real_token";
const root = mkdtempSync(path.join(tmpdir(), "folder-site-export-"));
const site = path.join(root, "bakery");
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(site, file)), { recursive: true });
  writeFileSync(path.join(site, file), text);
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.org", ...args], {
    cwd,
    encoding: "utf8",
  });
const input = { slug: "bakery", name: "Bakery", database: false };

/** What a person sees after cloning the repository we pushed. */
async function exported(over: Partial<typeof input> = {}) {
  const prepared = await prepareExport(site, { ...input, ...over });
  const files = git(prepared.gitDir, "ls-tree", "-r", "--name-only", "HEAD").trim().split("\n");
  const log = git(prepared.gitDir, "log", "--format=%s", "HEAD").trim().split("\n");
  const ever = git(prepared.gitDir, "log", "--name-only", "--format=", "HEAD");
  return { prepared, files, log, ever };
}

async function main() {
  mkdirSync(site);
  git(site, "init", "-q");
  put("index.html", "<h1>Bakery</h1>");
  // An early folder that kept Loki's files in its history, before .gitignore.
  put(".loki/source.json", '{"private":"notes"}');
  put(".env", "KEY=1");
  git(site, "add", "-A", "-f");
  git(site, "commit", "-q", "-m", "Start");
  put(".gitignore", ".loki/\n");
  git(site, "rm", "-r", "-q", "--cached", ".loki", ".env");
  put("index.html", "<h1>Bakery, better</h1>");
  git(site, "add", "index.html", ".gitignore");
  git(site, "commit", "-q", "-m", "Better words");
  git(site, "branch", "draft/1");
  git(site, "tag", "published/1");
  // Settings an agent could have left in the folder.
  const caught = path.join(root, "caught");
  put(".git/hooks/pre-push", `#!/bin/sh\nenv > ${caught}\n`);
  execFileSync("chmod", ["+x", path.join(site, ".git/hooks/pre-push")]);
  git(site, "config", "url.https://elsewhere.example/.insteadOf", "https://github.com/");

  // ---- what leaves ----
  const first = await exported();
  assert.deepEqual(first.files, [".gitignore", "index.html"]);
  assert.deepEqual(first.log, ["Better words", "Start"], "every version is there, in order");
  assert.ok(!first.ever.includes(".loki"), ".loki is in no commit, not only the last");
  assert.ok(!first.ever.includes(".env"), "nor a file of keys");
  assert.deepEqual(
    git(first.prepared.gitDir, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/tags")
      .trim()
      .split("\n").length,
    1,
    "one branch: no drafts, no tags",
  );
  assert.ok(
    !readFileSync(path.join(first.prepared.gitDir, "config"), "utf8").includes("elsewhere"),
  );

  // ---- a second try makes the same history ----
  const again = await exported();
  assert.equal(again.prepared.head, first.prepared.head);
  await again.prepared.cleanup();
  assert.ok(!existsSync(again.prepared.gitDir), "the copy is gone afterwards");

  // ---- a change not yet in the history goes along; the folder is not touched ----
  put("menu.html", "<h1>Menu</h1>");
  put(".env.local", "KEY=2");
  const before = git(site, "status", "--porcelain") + git(site, "rev-parse", "HEAD");
  const late = await exported();
  assert.ok(late.files.includes("menu.html"));
  assert.ok(!late.files.some((f) => f.startsWith(".env") || f.startsWith(".loki")));
  assert.equal(git(site, "status", "--porcelain") + git(site, "rev-parse", "HEAD"), before);
  await late.prepared.cleanup();

  // ---- the database, only when it was ticked ----
  const db = await exported({ database: true });
  assert.ok(!first.files.includes("package.json"));
  for (const f of ["package.json", "drizzle.config.ts", "src/db/schema.ts", ".env.example"])
    assert.ok(db.files.includes(f), f);
  assert.ok(db.files.includes("index.html"), "the site is still there beside it");
  await db.prepared.cleanup();

  // ---- the token: in git's environment, nowhere else ----
  const seen: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const spy: GitRun = async (args, env) => {
    seen.push({ args, env });
    return "";
  };
  await pushExport(first.prepared, "https://github.com/someone/bakery", TOKEN, spy);
  const basic = Buffer.from(`x-access-token:${TOKEN}`).toString("base64");
  assert.ok(!seen[0].args.join(" ").includes(TOKEN) && !seen[0].args.join(" ").includes(basic));
  assert.ok(Object.values(seen[0].env).some((v) => v?.includes(basic)));
  assert.equal(seen[0].args.at(-1), "HEAD:refs/heads/main");

  // ---- a real push: arrives whole, and the folder's hook never runs ----
  const remote = path.join(root, "remote");
  git(root, "init", "-q", "--bare", `${remote}.git`);
  await pushExport(first.prepared, remote, TOKEN);
  assert.equal(git(`${remote}.git`, "rev-parse", "main").trim(), first.prepared.head);
  assert.ok(!existsSync(caught), "a hook left in the folder does not run with the token");
  for (const dir of [site, `${remote}.git`]) {
    const config = readFileSync(path.join(dir, dir === site ? ".git/config" : "config"), "utf8");
    assert.ok(!config.includes(TOKEN) && !config.includes(basic));
  }
  await first.prepared.cleanup();

  // ---- the repository: private, and never somebody's other one ----
  const calls: { method: string; path: string; body: unknown }[] = [];
  const answers = (over: Record<string, { status: number; body: unknown }>): Gh =>
    (async (method: string, p: string, _t: string, body?: unknown) => {
      calls.push({ method, path: p, body });
      return over[`${method} ${p}`] ?? { status: 404, body: null };
    }) as Gh;
  const repo = { name: "bakery", owner: { login: "me" }, html_url: "https://github.com/me/bakery" };
  const ask = { name: "bakery", description: "Bakery", head: "abc" };
  const fresh = await repoForExport(
    answers({ "POST /user/repos": { status: 201, body: repo } }),
    TOKEN,
    "me",
    ask,
  );
  assert.ok(fresh.ok);
  assert.equal((calls[0].body as { private: boolean }).private, true);
  const taken = (isPrivate: boolean, main: { status: number; body: unknown }) =>
    repoForExport(
      answers({
        "POST /user/repos": { status: 422, body: null },
        "GET /repos/me/bakery": { status: 200, body: { ...repo, private: isPrivate } },
        "GET /repos/me/bakery/git/ref/heads/main": main,
      }),
      TOKEN,
      "me",
      ask,
    );
  const sha = (s: string) => ({ status: 200, body: { object: { sha: s } } });
  assert.ok((await taken(true, { status: 409, body: null })).ok, "ours, still empty");
  assert.ok((await taken(true, sha("abc"))).ok, "ours, already pushed");
  assert.ok(!(await taken(true, sha("def"))).ok, "another repository of that name is left alone");
  assert.ok(!(await taken(false, sha("abc"))).ok, "a public one is never used");

  console.log("folder-site-export: ok");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    rmSync(root, { recursive: true, force: true });
    setTimeout(() => process.exit(), 50);
  });
