/**
 * The branches a new worktree may start from, as they are on GitHub now
 * (R99, R137.10). The builder's own copy of a project is fetched only when it
 * is looked up by name, and it holds the default branch alone, because it was
 * cloned with a limited history. So a worktree could begin at an old commit,
 * and a chosen branch was often not there at all.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { gitAuthEnv } from "@/lib/git-auth-env";
import { PROJECT_DEFAULT_BASE } from "@/lib/project-default-base";
import { redactedErrorText } from "@/lib/secret-redact";

const run = promisify(execFile);
const FETCH_MS = 60_000;

/**
 * Fetch `branch` (or, for the project's default, whatever that branch is)
 * into refs/remotes/origin. Never throws and never moves a checkout: offline,
 * the worktree starts from what is here.
 */
export async function fetchBaseBranch(
  primaryDir: string,
  branch: string | null | undefined,
  token: string | null,
): Promise<void> {
  if (!fs.existsSync(path.join(primaryDir, ".git"))) return;
  const env = { ...gitAuthEnv(token), GIT_TERMINAL_PROMPT: "0" };
  const git = (args: string[], timeout: number) =>
    run("git", ["-C", primaryDir, ...args], { env, timeout }).then((r) => r.stdout.trim());
  try {
    const wanted = branch?.trim();
    const name =
      wanted && wanted !== PROJECT_DEFAULT_BASE
        ? wanted.replace(/^origin\//, "")
        : (
            await git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], 15_000).catch(
              () => "origin/main",
            )
          ).replace(/^origin\//, "");
    await git(["check-ref-format", "--branch", name], 15_000);
    // A limited copy stays limited; a full one is never cut short.
    const shallow = (await git(["rev-parse", "--is-shallow-repository"], 15_000)) === "true";
    await git(
      [
        "fetch",
        ...(shallow ? ["--depth", "50"] : []),
        "origin",
        `+refs/heads/${name}:refs/remotes/origin/${name}`,
      ],
      FETCH_MS,
    );
  } catch (e) {
    console.warn(`[worktree] base branch not fetched in ${primaryDir}: ${redactedErrorText(e)}`);
  }
}
