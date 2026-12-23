/**
 * The branch checked out in a folder, and the one its worktree was cut from,
 * read from files: a heartbeat asks for every open session, and starting git
 * for each one costs more than the answer. Null for a folder that is no
 * checkout, or on no branch.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** Loki's own note in the worktree's git folder: git keeps no record of it. */
const BASE_FILE = "loki-base";

function gitDirOf(dir: string): string {
  const dot = join(dir, ".git");
  // A worktree has a file here that names its own git folder.
  return statSync(dot).isDirectory()
    ? dot
    : resolve(
        dir,
        readFileSync(dot, "utf8")
          .replace(/^gitdir:\s*/, "")
          .trim(),
      );
}

export function branchOf(dir: string | null | undefined): string | null {
  if (!dir) return null;
  try {
    const head = readFileSync(join(gitDirOf(dir), "HEAD"), "utf8").trim();
    return head.startsWith("ref: refs/heads/") ? head.slice("ref: refs/heads/".length) : null;
  } catch {
    return null;
  }
}

/** Written once, when the worktree is cut (R104). Never fails a start. */
export function recordBase(dir: string, base: string | null): void {
  if (!base) return;
  try {
    writeFileSync(join(gitDirOf(dir), BASE_FILE), `${base}\n`);
  } catch {
    /* the session simply shows no base */
  }
}

export function baseOf(dir: string | null | undefined): string | null {
  if (!dir) return null;
  try {
    const base = readFileSync(join(gitDirOf(dir), BASE_FILE), "utf8").trim();
    return base.replace(/^refs\/(?:heads|remotes)\//, "") || null;
  } catch {
    return null;
  }
}
