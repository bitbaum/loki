/**
 * Worktree-per-agent — run each dispatched agent in its own git worktree so it
 * can never collide with the primary checkout (or another agent) on a shared
 * index/HEAD.
 *
 * Why (incident, 2026-07-17): an autopilot mid-run executed `git add -A` in the
 * primary checkout while a second agent had a branch checked out there — the
 * autopilot's commit swallowed the other agent's files AND landed on the wrong
 * branch, because two agents shared one worktree/index. Isolation at the
 * filesystem level is the only fix that holds under `add -A`.
 *
 * Design mirrors box-workspace.ts (the existing dir-swap precedent): a pure
 * "resolve the effective dir" helper called from the launch path, gated by an
 * env flag, degrading gracefully to the primary dir on any failure — the flag
 * can only add isolation, never break a launch.
 *
 *   primary checkout        <dir>                    (human's / never dispatched-into)
 *   worktree per dispatch   ~/.loki/worktrees/<tab>/<runId>
 *   branch per dispatch     fc/<runId>  (from the primary's current HEAD; a
 *                           lane tab from the remote default branch)
 *
 * Untracked essentials (node_modules, .env*) are symlinked from the primary so
 * the agent can build/test immediately — a bare worktree without deps would
 * push every agent through a full install.
 *
 * Cleanup: `removeWorktreeIfClean` deletes a worktree only when it has no
 * uncommitted changes AND no unpushed commits — an agent's unfinished work is
 * never destroyed. `pruneWorktrees` sweeps stale clean ones (crashed runs).
 */
import { branchOf, recordBase } from "@/lib/agent-execution/git-branch";
import { PROJECT_DEFAULT_BASE } from "@/lib/project-default-base";
import { sanitizeRunKey, worktreeBranchName } from "@/lib/run-branches";
import { baseProjectKey, isDerivedRunTab } from "@/lib/run-tab";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { redactedErrorText } from "@/lib/secret-redact";

/** Master switch, default OFF for safe rollout (the same flag pattern that
 *  carried owned PTYs from opt-in to the only substrate; worktrees start
 *  opt-in). Set LOKI_WORKTREE_DISPATCH=true to enable. */
export const WORKTREE_DISPATCH_ENABLED = process.env.LOKI_WORKTREE_DISPATCH === "true";

const WORKTREES_ROOT =
  process.env.LOKI_WORKTREES_ROOT || path.join(os.homedir(), ".loki", "worktrees");

/** Untracked artifacts linked from the primary checkout into a fresh worktree.
 *  Symlinks, not copies: deps stay warm and env stays single-sourced. */
const LINKED_ARTIFACTS = ["node_modules", ".env", ".env.local", ".env.selfhost.local"];

const sanitize = sanitizeRunKey;

function git(dir: string, args: string[], timeoutMs = 60_000): string {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: timeoutMs,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function worktreeBranch(runId: string): string {
  return worktreeBranchName(runId);
}

export function worktreePath(tab: string, runId: string): string {
  return path.join(WORKTREES_ROOT, sanitize(tab), sanitize(runId));
}

/**
 * True when `cwd` is inside one of THIS project's dispatch worktrees: the
 * project tab's own folder, or a derived run-tab's ("<project>~<runId8>",
 * sanitized to "<project>-<runId8>").
 *
 * Why it exists (2026-10-02, xhiva-art-refresh): the agent ran in
 * ~/.loki/worktrees/<project>-2ba3ac62/<runId> while "is an agent running?"
 * only matched the primary checkout, so a working agent read as absent
 * everywhere — the build card said "no agent has picked it up, starting again
 * is safe", Terminal said "session ended", Ask left it out, and the run never
 * closed. The suffix is exactly eight hex characters, so a different project
 * whose name merely starts the same ("loki" vs "loki-cli") never matches.
 */
export function isProjectWorktreeDir(
  cwd: string,
  tab: string,
  root: string = WORKTREES_ROOT,
): boolean {
  const rel = path.relative(root, cwd);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  const first = rel.split(path.sep)[0];
  const base = sanitize(tab);
  return (
    first === base ||
    (first.startsWith(`${base}-`) && /^[0-9a-f]{8}$/.test(first.slice(base.length + 1)))
  );
}

/**
 * A worktree an ended session left behind, checked before a new session works
 * in it: it is one of Loki's own worktrees, of this tab's project, and still a
 * checkout. Null otherwise; the caller refuses rather than falling back to a
 * folder nobody picked.
 */
export function existingWorktree(
  dir: string,
  tab: string,
  root: string = WORKTREES_ROOT,
): string | null {
  const wanted = path.resolve(dir);
  if (!isProjectWorktreeDir(wanted, baseProjectKey(tab), root)) return null;
  return fs.existsSync(path.join(wanted, ".git")) ? wanted : null;
}

/** True when the dir is inside a git repository (worktrees only make sense there). */
function isGitRepo(dir: string): boolean {
  try {
    return git(dir, ["rev-parse", "--is-inside-work-tree"]) === "true";
  } catch {
    return false;
  }
}

/** Link untracked essentials (deps, env) from the primary checkout so the agent
 *  can run verify/build immediately. Best-effort per artifact — a missing
 *  node_modules just means the agent installs. */
function linkArtifacts(primaryDir: string, wtDir: string): void {
  for (const name of LINKED_ARTIFACTS) {
    const src = path.join(primaryDir, name);
    const dst = path.join(wtDir, name);
    try {
      if (!fs.existsSync(src) || fs.existsSync(dst)) continue;
      fs.symlinkSync(src, dst);
    } catch {
      /* best-effort — agent falls back to installing / missing env surfaces in-run */
    }
  }
}

/**
 * The commit a chosen base branch means. "main" on a builder is its checkout's
 * own copy, which can be weeks old, so the branch as it is on the remote comes
 * first. Only a side branch with commits that were never pushed is taken as it
 * is here: those commits exist nowhere else. PROJECT_DEFAULT_BASE is whatever
 * the repository's own default branch is, `main` or not.
 */
export function chosenBaseRef(primaryDir: string, name: string): string {
  const onDefault = laneBaseRef(primaryDir);
  if (name === PROJECT_DEFAULT_BASE) return onDefault;
  const remote = `origin/${name}`;
  const holds = (args: string[]) => {
    try {
      git(primaryDir, args);
      return true;
    } catch {
      return false;
    }
  };
  if (!holds(["rev-parse", "--verify", "--quiet", `refs/remotes/${remote}`])) return name;
  if (remote === onDefault) return remote;
  if (!holds(["rev-parse", "--verify", "--quiet", `refs/heads/${name}`])) return remote;
  return holds(["merge-base", "--is-ancestor", `refs/heads/${name}`, `refs/remotes/${remote}`])
    ? remote
    : name;
}

/**
 * Resolve the effective working dir for a dispatch: an isolated worktree at
 * ~/.loki/worktrees/<tab>/<runId> on branch fc/<runId>, created from the
 * primary checkout's current HEAD — except for a lane tab (`<project>~<run>`),
 * which starts from the remote default branch (laneBaseRef).
 *
 * Graceful degradation: any failure (not a git repo, git missing, disk full)
 * logs and returns the primary dir — the dispatch proceeds exactly as before
 * the feature existed. Idempotent per (tab, runId): re-launching a run
 * re-attaches to its existing worktree.
 */
export function ensureWorktreeWorkspace(
  tab: string,
  primaryDir: string,
  runId: string,
  chosenBase?: string | null,
): string {
  try {
    if (!runId || !primaryDir || !fs.existsSync(primaryDir)) return primaryDir;
    if (!isGitRepo(primaryDir)) return primaryDir;

    const wtDir = worktreePath(tab, runId);
    if (fs.existsSync(path.join(wtDir, ".git"))) {
      // Re-attach (runner restart mid-run, retried launch).
      linkArtifacts(primaryDir, wtDir);
      return wtDir;
    }

    fs.mkdirSync(path.dirname(wtDir), { recursive: true });
    const branch = worktreeBranch(runId);
    // -B: a crashed earlier attempt may have left the branch without a
    // worktree; reuse it rather than failing the launch.
    const named = chosenBase?.trim();
    const base = named
      ? chosenBaseRef(primaryDir, named)
      : isDerivedRunTab(tab)
        ? laneBaseRef(primaryDir)
        : "HEAD";
    git(primaryDir, ["worktree", "add", "-B", branch, wtDir, base], 120_000);
    recordBase(wtDir, base === "HEAD" ? branchOf(primaryDir) : base);
    linkArtifacts(primaryDir, wtDir);
    console.log(`[worktree] ${tab}: dispatch runs in ${wtDir} (branch ${branch} from ${base})`);
    return wtDir;
  } catch (e) {
    console.warn(`[worktree] ${tab}: falling back to primary checkout: ${redactedErrorText(e)}`);
    return primaryDir;
  }
}

/** The newest worktree folder of a tab that is still on disk, or null. */
export function newestWorktreeOf(tab: string): string | null {
  const tabRoot = path.join(WORKTREES_ROOT, sanitize(tab));
  let best: { dir: string; mtime: number } | null = null;
  try {
    for (const name of fs.readdirSync(tabRoot)) {
      const dir = path.join(tabRoot, name);
      const st = fs.statSync(dir);
      if (st.isDirectory() && (!best || st.mtimeMs > best.mtime)) best = { dir, mtime: st.mtimeMs };
    }
  } catch {
    return null;
  }
  return best?.dir ?? null;
}

/**
 * The worktree an ENDED session ran in, for resuming it in place.
 *
 * Never creates a new line of work: the existing worktree is returned as it
 * is, or, when only the folder was swept (a clean worktree is removed when its
 * tab closes), it is put back on the run's own branch — the commits are still
 * there. Null when neither the folder nor the branch exists: there is nothing
 * to resume, and the caller says "session ended" instead of quietly starting
 * a second copy on a fresh branch.
 */
export function existingWorktreeWorkspace(
  tab: string,
  primaryDir: string,
  runId: string,
): string | null {
  try {
    if (!runId || !primaryDir || !fs.existsSync(primaryDir) || !isGitRepo(primaryDir)) return null;
    const wtDir = worktreePath(tab, runId);
    if (fs.existsSync(path.join(wtDir, ".git"))) {
      linkArtifacts(primaryDir, wtDir);
      return wtDir;
    }
    const branch = worktreeBranch(runId);
    try {
      git(primaryDir, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
    } catch {
      return null;
    }
    fs.mkdirSync(path.dirname(wtDir), { recursive: true });
    git(primaryDir, ["worktree", "prune"]);
    // No -B: the branch is checked out where it stands.
    git(primaryDir, ["worktree", "add", wtDir, branch], 120_000);
    linkArtifacts(primaryDir, wtDir);
    console.log(`[worktree] ${tab}: resumed in ${wtDir} (branch ${branch})`);
    return wtDir;
  } catch (e) {
    console.warn(`[worktree] ${tab}: nothing to resume: ${redactedErrorText(e)}`);
    return null;
  }
}

/**
 * Where a lane's own branch starts: the tip of the remote default branch
 * ("origin/main"), or HEAD when the checkout has no such ref.
 *
 * A lane is a run beside the project's own session, in a worktree of the same
 * checkout. That checkout's HEAD is the shared session's run branch (the cloud
 * builder puts every new run on `loki/run-<id8>`, box-workspace
 * startRunBranch), so a lane cut from HEAD began with another run's unmerged
 * commits, and its pull request carried them. A fresh one-off asked for a
 * clean look at the project and got the other session's work instead.
 *
 * As fresh as the checkout's last fetch: the cloud builder fetches it just
 * before a lane is cut (ensureBoxWorkspace).
 */
export function laneBaseRef(primaryDir: string): string {
  try {
    const ref = git(primaryDir, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    if (ref.startsWith("origin/")) return ref;
  } catch {
    // origin/HEAD unset (an old clone): try the usual names.
  }
  for (const name of ["main", "master"]) {
    try {
      git(primaryDir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${name}`]);
      return `origin/${name}`;
    } catch {
      // not this one
    }
  }
  return "HEAD";
}

/**
 * The checkout a worktree belongs to, or null when `dir` is not a linked
 * worktree. Lets close_tab prune a lane that was reopened after a builder
 * restart, when the runner no longer remembers which checkout it came from.
 */
export function primaryCheckoutOf(dir: string): string | null {
  try {
    const common = git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const own = git(dir, ["rev-parse", "--path-format=absolute", "--git-dir"]);
    if (!common || common === own || path.basename(common) !== ".git") return null;
    return path.dirname(common);
  } catch {
    return null;
  }
}

/** The folder's changed and new paths (`git status --porcelain`), without the
 *  artifact symlinks WE created (node_modules, .env*): they are recreatable,
 *  not work — and in repos that don't gitignore them they show as untracked,
 *  which would block cleanup forever. */
function uncommittedLines(wtDir: string): string[] {
  return git(wtDir, ["status", "--porcelain"])
    .split("\n")
    .filter((line) => {
      if (!line) return false;
      const p = line.slice(3).replace(/\/$/, "");
      if (!line.startsWith("??") || !LINKED_ARTIFACTS.includes(p)) return true;
      try {
        return !fs.lstatSync(path.join(wtDir, p)).isSymbolicLink();
      } catch {
        return true;
      }
    });
}

/** A session's own work folder: one Loki made for it under the worktrees
 *  root. A shared checkout is not: what lies in it is not one session's. */
export function isSessionWorktree(dir: string, root: string = WORKTREES_ROOT): boolean {
  const rel = path.relative(root, dir);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * The work a folder holds that exists nowhere else: paths not committed, and
 * commits no remote has. Null when git cannot say (not a repository, or the
 * folder is gone); a caller that guards work treats that as "cannot tell".
 * A repository with no remote at all has nowhere to push, so its commits are
 * not "unpushed" (a preview folder is that by design).
 */
export function worktreeWork(dir: string): { uncommitted: number; unpushed: number } | null {
  try {
    const uncommitted = uncommittedLines(dir).length;
    const hasRemote = git(dir, ["remote"]).length > 0;
    const unpushed = hasRemote
      ? Number(git(dir, ["rev-list", "--count", "HEAD", "--not", "--remotes"]))
      : 0;
    return { uncommitted, unpushed: Number.isFinite(unpushed) ? unpushed : 0 };
  } catch {
    return null;
  }
}

/** True when the worktree has no uncommitted changes and no commits that exist
 *  only locally (unpushed and unmerged into any other ref). */
function isWorktreeClean(wtDir: string): boolean {
  try {
    if (uncommittedLines(wtDir).length > 0) return false;
    // Commits reachable from HEAD but from no OTHER ref = work that would be
    // lost on removal. NB: `--not --all` is a trap here — --all includes the
    // worktree's own branch, so the count would always be 0. Exclude only the
    // own branch; remotes are refs too, so pushed work counts as shared.
    const ownBranch = git(wtDir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const otherRefs = git(wtDir, ["for-each-ref", "--format=%(refname)"])
      .split("\n")
      .filter((r) => r && r !== `refs/heads/${ownBranch}`);
    if (otherRefs.length === 0) return false; // nothing to be shared WITH → keep
    const onlyHere = git(wtDir, ["rev-list", "HEAD", "--not", ...otherRefs, "--count"]);
    return onlyHere === "0";
  } catch {
    return false; // can't prove it's safe → treat as dirty
  }
}

/**
 * Remove a run's worktree if (and only if) it holds no unsaved/unshared work.
 * Returns what happened so the caller can log/surface it. The branch is
 * deleted only when fully merged elsewhere (`-d`, not `-D`).
 */
export function removeWorktreeIfClean(
  tab: string,
  primaryDir: string,
  runId: string,
): "removed" | "kept-dirty" | "absent" {
  const wtDir = worktreePath(tab, runId);
  if (!fs.existsSync(wtDir)) return "absent";
  if (!isWorktreeClean(wtDir)) {
    console.log(`[worktree] ${tab}/${runId}: kept (uncommitted or unshared work)`);
    return "kept-dirty";
  }
  try {
    git(primaryDir, ["worktree", "remove", wtDir], 120_000);
  } catch {
    // Symlinked artifacts or stray untracked files can block a plain remove
    // even when git-clean; the tree is verified clean, so force is safe.
    try {
      git(primaryDir, ["worktree", "remove", "--force", wtDir], 120_000);
    } catch (e) {
      console.warn(`[worktree] ${tab}/${runId}: remove failed: ${redactedErrorText(e)}`);
      return "kept-dirty";
    }
  }
  try {
    git(primaryDir, ["branch", "-d", worktreeBranch(runId)]);
  } catch {
    /* branch has unmerged commits (pushed elsewhere) or already gone — fine */
  }
  return "removed";
}

/** Sweep all of a tab's worktrees, removing every clean one. Crash-recovery:
 *  runs that never reached their close hook leave worktrees behind; this keeps
 *  the pool bounded without ever touching dirty trees. Returns removed count.
 *  A worktree another open session works in stays, clean or not: closing one
 *  tab used to take the folder from under a second session in it (R149).
 *  `inUse` is the folders of the sessions that stay open. */
export function pruneWorktrees(
  tab: string,
  primaryDir: string,
  inUse: readonly string[] = [],
): number {
  const tabRoot = path.join(WORKTREES_ROOT, sanitize(tab));
  let removed = 0;
  let entries: string[];
  try {
    entries = fs.readdirSync(tabRoot);
  } catch {
    return 0;
  }
  for (const runId of entries) {
    const wtDir = worktreePath(tab, runId);
    if (inUse.some((dir) => dir === wtDir || dir.startsWith(`${wtDir}${path.sep}`))) continue;
    if (removeWorktreeIfClean(tab, primaryDir, runId) === "removed") removed++;
  }
  // Clear git's bookkeeping for any worktree dirs deleted out-of-band.
  try {
    git(primaryDir, ["worktree", "prune"]);
  } catch {
    /* primary gone or not a repo — nothing to prune */
  }
  return removed;
}

/**
 * One-line instruction appended to a dispatch prompt when the agent runs in a
 * worktree — how to ship work without fighting the isolation. Kept here so the
 * prompt text and the mechanism can't drift apart.
 *
 * It used to end "git push origin HEAD:main". Every lane and every one-off
 * session got that line, beside a task that said to open a pull request: on a
 * protected main the push is refused and the agent improvises, and on an
 * unprotected repository the work lands unreviewed with no pull request, on a
 * branch Loki never counts as the run's (lib/run-branches), so the track says
 * nothing reached GitHub. The pull request is how work lands; whether it is a
 * draft is the task's to say (a client's change is one, lib/feedback/compose-
 * dispatch).
 */
export function worktreePromptNote(runId: string): string {
  return (
    `NOTE: you are in an isolated git worktree on branch ${worktreeBranch(runId)} ` +
    `(worktree-per-agent isolation). Work and commit here as normal. To ship your ` +
    `work: git push -u origin HEAD, then open a pull request from this branch ` +
    `(a draft only where the task asks for one). Never push to main and never ` +
    `merge it yourself. Do not switch branches or cd to the primary checkout.`
  );
}

/** The repository's standing rules for lanes, kept in the repository. */
export const LANE_RULES_FILE = ".loki/lane-rules.md";

/**
 * One line that points a new lane at the repository's own rules file, when
 * the repository has one. The rules (the heavy-step lock, memory, merge not
 * rebase, no force and no `--no-verify`) used to be pasted into every task
 * prompt by whoever dispatched it — a screen of housekeeping above the
 * request, different each time. Now they live in one file, and a prompt
 * carries the task.
 */
export function laneRulesNote(dir: string): string | null {
  try {
    if (!fs.statSync(path.join(dir, LANE_RULES_FILE)).isFile()) return null;
  } catch {
    return null;
  }
  return `Standing rules for this repository are in ${LANE_RULES_FILE}. Read that file before your first command and follow it; they are not repeated here.`;
}
