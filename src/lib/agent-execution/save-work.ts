/**
 * Put a session's uncommitted work on a branch of its own, so the session can
 * be closed and its place given to other work (R140.1).
 *
 * The folder, its branch and its index are not touched: the commit is made
 * from a second index, beside the session's own. Nothing is pushed. What git
 * ignores (a .env file) is not in it, as in any commit.
 *
 * The builder runs this outside the session's container, on a repository the
 * session could configure. So nothing a repository can name as a command runs:
 * no hooks, no file watcher, no content filters.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type SavedWork =
  { ok: true; branch: string | null; files: number } | { ok: false; why: string };

const SAVE_TIMEOUT_MS = 60_000;

export function savedWorkBranch(tab: string, now: number): string {
  const name = tab
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `loki-saved/${name || "session"}-${now.toString(36)}`;
}

/** `branch` is null when there was nothing uncommitted: it is all in commits. */
export function saveWorkToBranch(tab: string, dir: string, now = Date.now()): SavedWork {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "loki-save-"));
  const quiet = ["core.hooksPath=/dev/null", "core.fsmonitor=false", "commit.gpgSign=false"];
  const git = (args: string[]) =>
    execFileSync("git", [...quiet.flatMap((setting) => ["-c", setting]), "-C", dir, ...args], {
      encoding: "utf8",
      timeout: SAVE_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        ...process.env,
        GIT_INDEX_FILE: path.join(scratch, "index"),
        GIT_AUTHOR_NAME: "Loki",
        GIT_AUTHOR_EMAIL: "loki-builder@users.noreply.github.com",
        GIT_COMMITTER_NAME: "Loki",
        GIT_COMMITTER_EMAIL: "loki-builder@users.noreply.github.com",
      },
    }).trim();
  try {
    const head = git(["rev-parse", "--verify", "HEAD"]);
    for (const key of git(["config", "--list", "--name-only", "-z"]).split("\0")) {
      const filter = /^(filter\.[\s\S]+)\.(?:clean|smudge|process|required)$/.exec(key)?.[1];
      // A name with "=" cannot be switched off this way, so nothing is run.
      if (filter?.includes("=")) throw new Error("unusable filter name");
      if (filter) quiet.push(`${filter}.clean=`, `${filter}.process=`, `${filter}.required=false`);
    }
    git(["read-tree", head]);
    git(["add", "-A"]);
    const tree = git(["write-tree"]);
    if (tree === git(["rev-parse", `${head}^{tree}`])) return { ok: true, branch: null, files: 0 };
    const files = git(["diff", "--cached", "--name-only", "-z", head]).split("\0").filter(Boolean);
    const commit = git(["commit-tree", tree, "-p", head, "-m", "Saved by Loki: work in progress"]);
    const branch = savedWorkBranch(tab, now);
    // The empty old value: refused if a branch of that name is there already.
    git(["update-ref", `refs/heads/${branch}`, commit, ""]);
    return { ok: true, branch, files: files.length };
  } catch {
    return { ok: false, why: "Its changes could not be saved, so it stays open." };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export function savedWorkLine(saved: SavedWork & { ok: true }): string {
  return saved.branch
    ? `closed; ${saved.files} changed ${saved.files === 1 ? "file is" : "files are"} on the branch ${saved.branch}`
    : "closed; its work is in its commits";
}
