/**
 * The copy of a folder site's history that leaves for GitHub (PRD R945), and
 * the push. No database in here (scripts/test/folder-site-export.ts runs it
 * with real git); lib/previews/export.ts is what a press runs.
 *
 * The person's token is the reason this works on a copy. An agent writes in
 * the folder, so its git settings and hooks are not to be trusted with a
 * credential. A fresh bare copy in a temporary place has neither; git runs
 * there with no settings but its own, and the token reaches it through the
 * environment (lib/git-auth-env), never a command line or a file.
 */
import { execFile } from "child_process";
import { existsSync } from "fs";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { promisify } from "util";
import { gitAuthEnv } from "@/lib/git-auth-env";
import { LOKI_DIR } from "@/lib/previews/improvements";
import { plainSiteDatabaseFiles } from "@/lib/sites/export-files";
import { createOwnRepo, type Gh, type OwnRepo, type OwnRepoFailure } from "@/lib/sites/own-repo";

const execGit = promisify(execFile);

export type GitRun = (args: string[], env: NodeJS.ProcessEnv) => Promise<string>;

const runGit: GitRun = async (args, env) =>
  (await execGit("git", args, { env, timeout: 100_000, maxBuffer: 16 * 1024 * 1024 })).stdout;

/** Never part of the repository: Loki's own files, and settings with keys in them. */
const LEFT_OUT = [LOKI_DIR, ":(glob)**/.env", ":(glob)**/.env.local"];
const IGNORED = `${LOKI_DIR}/\n.env\n.env.local\n`;

export type PreparedExport = {
  gitDir: string;
  head: string;
  env: NodeJS.ProcessEnv;
  cleanup(): Promise<void>;
};

/**
 * The folder's history as a bare copy, ready to push: the site's own branch
 * only (no drafts), with Loki's files taken out of every commit, whatever is
 * in the folder but not yet in its history as one more, and the database
 * starter as the last when it is wanted.
 */
export async function prepareExport(
  dir: string,
  input: { slug: string; name: string; database: boolean },
  run: GitRun = runGit,
): Promise<PreparedExport> {
  const work = await mkdtemp(path.join(tmpdir(), "loki-export-"));
  const cleanup = () => rm(work, { recursive: true, force: true });
  try {
    const gitDir = path.join(work, "site.git");
    const settings = path.join(work, "gitconfig");
    const ignored = path.join(work, "ignored");
    await writeFile(ignored, IGNORED);
    await writeFile(
      settings,
      `[safe]\n\tdirectory = *\n[user]\n\tname = Loki\n\temail = loki@orangecat.ch\n[core]\n\thooksPath = /dev/null\n\texcludesFile = ${ignored}\n`,
    );
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: process.env.NODE_ENV,
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      HOME: work,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: settings,
      GIT_TERMINAL_PROMPT: "0",
    };
    await run(
      ["clone", "-q", "--bare", "--no-local", "--single-branch", "--no-tags", dir, gitDir],
      env,
    );
    const git = (args: string[], extra: Record<string, string> = {}) =>
      run(["--git-dir", gitDir, ...args], { ...env, ...extra });

    const kept = await git(["log", "--format=%H", "-1", "HEAD", "--", ...LEFT_OUT]);
    if (kept.trim())
      await run(
        [
          "-C",
          gitDir,
          "filter-branch",
          "--index-filter",
          `git rm -r -q --cached --ignore-unmatch -- ${LEFT_OUT.map((p) => `'${p}'`).join(" ")}`,
          "--",
          "HEAD",
        ],
        { ...env, FILTER_BRANCH_SQUELCH_WARNING: "1" },
      );

    // Dated like the last change, so exporting the same folder twice makes the
    // same commits and a second try can tell its own first one.
    const date = (await git(["log", "-1", "--format=%cI", "HEAD"])).trim();
    const dated = { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
    /** The files of `tree`, on top of what is there, as one commit if they change anything. */
    const commitFrom = async (tree: string, add: string[], message: string) => {
      const from = ["-c", "core.bare=false", "--work-tree", tree];
      await git([...from, "add", ...add]);
      const changed = await git(["diff-index", "--cached", "--name-only", "HEAD"]);
      if (changed.trim()) await git([...from, "commit", "-q", "-m", message], dated);
    };
    await git(["read-tree", "HEAD"]);
    await commitFrom(dir, ["-A"], "Changes since the last version");

    if (input.database) {
      const starter = path.join(work, "starter");
      await mkdir(starter);
      for (const [file, content] of Object.entries(plainSiteDatabaseFiles(input))) {
        // The site's own file of that name is the one that stays.
        if (existsSync(path.join(dir, file))) continue;
        await mkdir(path.dirname(path.join(starter, file)), { recursive: true });
        await writeFile(path.join(starter, file), content);
      }
      await commitFrom(starter, ["--ignore-removal", "."], "Ready for a database");
    }
    const head = (await git(["rev-parse", "HEAD"])).trim();
    return { gitDir, head, env, cleanup };
  } catch (e) {
    await cleanup();
    throw e;
  }
}

/** The copy's one branch, to `main` of an empty repository (or the same one again). */
export async function pushExport(
  prepared: PreparedExport,
  repoUrl: string,
  token: string,
  run: GitRun = runGit,
): Promise<void> {
  await run(
    ["--git-dir", prepared.gitDir, "push", "-q", `${repoUrl}.git`, "HEAD:refs/heads/main"],
    gitAuthEnv(token, { remoteUrl: repoUrl, base: prepared.env }),
  );
}

/**
 * The repository to push to: a new private one, or the one an interrupted try
 * already made. "Already made" means private and either empty or holding
 * exactly this history; anything else of that name is the person's own.
 */
export async function repoForExport(
  call: Gh,
  token: string,
  login: string,
  input: { name: string; description: string; head: string },
): Promise<{ ok: true; repo: OwnRepo } | OwnRepoFailure> {
  const made = await createOwnRepo(call, token, { ...input, autoInit: false });
  if (made.ok || made.code !== "name-taken") return made;
  const full = `/repos/${login}/${input.name}`;
  const existing = await call<OwnRepo>("GET", full, token);
  if (existing.status !== 200 || !existing.body?.private) return made;
  const main = await call<{ object: { sha: string } }>("GET", `${full}/git/ref/heads/main`, token);
  // 409 is GitHub's "this repository is empty".
  const ours = main.status === 409 || main.body?.object?.sha === input.head;
  return ours ? { ok: true, repo: existing.body } : made;
}
