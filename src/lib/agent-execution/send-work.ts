/**
 * Send what a session has in its folder to the project's own repository, so
 * another machine can go on from exactly there (R907): its commits, and what
 * it never committed (save-work).
 *
 * Until 24 Dec 2026 work that changed machines went on "from what was pushed",
 * and the only way to push the rest was to ask the session's agent. An agent
 * that is out of its limit cannot be asked, and that is when work moves.
 *
 * The push runs outside the session's box with this machine's own access to
 * the repository, so nothing the session could write decides how it runs: it
 * is made from an empty repository of its own that only borrows the folder's
 * objects, to the address the control plane gave, and never with force.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { isHandoffBranch } from "@/lib/handoff/branch";
import { gitAuthEnv } from "@/lib/git-auth-env";
import { isCloneableGitUrl, normalizeGitHubCloneUrl } from "@/lib/git-url";
import { commandFailure, pushIsBlocked } from "@/lib/salvage-plan";
import { containsSecret } from "@/lib/secret-redact";
import type { WorkspaceSource } from "./box-workspace";
import { saveWorkToBranch } from "./save-work";

const run = promisify(execFile);
const READ_MS = 60_000;
const PUSH_MS = 180_000;
/** More change than this is not read for keys, so it is not sent either. */
const MAX_READ_BYTES = 64 * 1024 * 1024;

export type SentWork = { ok: true; branch: string; files: number } | { ok: false; why: string };

export async function sendWork(input: {
  tab: string;
  dir: string;
  branch: string;
  source: WorkspaceSource | null;
  /** Test only: an address that is not GitHub's. */
  allowUrl?: (url: string) => boolean;
  now?: number;
}): Promise<SentWork> {
  const { tab, dir, branch, source } = input;
  const url = source?.gitUrl?.trim() ?? "";
  const allowed = input.allowUrl ?? isCloneableGitUrl;
  if (!isHandoffBranch(branch)) return { ok: false, why: "Not a branch Loki sends work to." };
  if (!url || !allowed(url)) {
    return { ok: false, why: "The project's repository is not known, so its work stays here." };
  }
  const read = async (args: string[], cwd: string, stdin?: string) => {
    const call = run(
      "git",
      ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-C", cwd, ...args],
      { timeout: READ_MS, maxBuffer: MAX_READ_BYTES },
    );
    if (stdin !== undefined) call.child.stdin?.end(stdin);
    return (await call).stdout.trim();
  };
  // A freeze set on the remote is obeyed here as it is everywhere else.
  const pushUrl = await read(["config", "--get", "remote.origin.pushurl"], dir).catch(() => "");
  if (pushIsBlocked(pushUrl)) {
    return {
      ok: false,
      why: "Pushes to this repository are switched off, so its work stays here.",
    };
  }
  const saved = saveWorkToBranch(tab, dir, input.now);
  if (!saved.ok) return saved;

  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "loki-send-"));
  try {
    const commit = await read(
      ["rev-parse", "--verify", `${saved.branch ? `refs/heads/${saved.branch}` : "HEAD"}^{commit}`],
      dir,
    );
    const known = await read(["for-each-ref", "--format=%(objectname)", "refs/remotes"], dir);
    const common = path.resolve(dir, await read(["rev-parse", "--git-common-dir"], dir));
    await read(["init", "-q", "--bare", "."], bare);
    fs.writeFileSync(
      path.join(bare, "objects", "info", "alternates"),
      `${path.join(common, "objects")}\n`,
    );
    // A limited copy says where its history ends in this file.
    const shallow = path.join(common, "shallow");
    if (fs.existsSync(shallow)) fs.copyFileSync(shallow, path.join(bare, "shallow"));

    const news = [
      commit,
      ...known
        .split("\n")
        .filter(Boolean)
        .map((sha) => `^${sha}`),
    ];
    const changes = await read(
      ["log", "-p", "--no-ext-diff", "--no-textconv", "--stdin"],
      bare,
      `${news.join("\n")}\n`,
    );
    if (containsSecret(changes)) {
      return {
        ok: false,
        why: "Its changes hold something that looks like a key, so they were not sent.",
      };
    }
    const env = {
      ...gitAuthEnv(source?.token, { remoteUrl: normalizeGitHubCloneUrl(url) }),
      GIT_TERMINAL_PROMPT: "0",
      GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
    };
    // With a token of the account the web address is used; without one, the
    // address as the person has it, with their own sign-in.
    const to = source?.token ? (normalizeGitHubCloneUrl(url) ?? url) : url;
    await run("git", ["-C", bare, "push", "--quiet", to, `${commit}:refs/heads/${branch}`], {
      env,
      timeout: PUSH_MS,
    });
    return { ok: true, branch, files: saved.files };
  } catch (e) {
    return { ok: false, why: commandFailure(e, "sending the work") };
  } finally {
    fs.rmSync(bare, { recursive: true, force: true });
  }
}
