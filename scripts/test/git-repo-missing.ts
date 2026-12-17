/**
 * A repository git cannot find is named, with the fix, instead of raw
 * "no checkout".
 *
 * Dev Nerd (2026-12): the runner cloned github.com/bitbaum/nerd, which does
 * not exist, and the run failed with `no checkout of "nerd" on this builder:
 * git failed while cloning …`. This runs the real clone path
 * (ensureBoxWorkspace) with a `git` on PATH that answers as GitHub does for a
 * missing repository, then the desktop runner's refusal (dispatchLaunchDir),
 * and checks that no credential reaches any of it.
 * Run: npx tsx scripts/test/git-repo-missing.ts
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FAKE = "gho_FAKE0000000000000000000000000000";
const B64 = Buffer.from(`x-access-token:${FAKE}`).toString("base64");

const root = mkdtempSync(join(tmpdir(), "git-repo-missing-"));
const bin = join(root, "bin");
mkdirSync(bin);
mkdirSync(join(root, "home"));
// GitHub's answer to a clone of a repository that is not there, plus the
// credential header in Node's "Command failed" line, as on 2026-12-13.
writeFileSync(
  join(bin, "git"),
  `#!/bin/sh
echo "Cloning into '$5'..." >&2
echo "remote: Repository not found." >&2
echo "fatal: repository 'https://github.com/bitbaum/nerd.git/' not found" >&2
echo "trace: header AUTHORIZATION: basic ${B64}" >&2
exit 128
`,
);
chmodSync(join(bin, "git"), 0o755);

process.env.HOME = join(root, "home");
process.env.LOKI_BOX_DEV_ROOT = join(root, "dev");
process.env.PATH = `${bin}:${process.env.PATH}`;

const said: string[] = [];
for (const m of ["log", "info", "warn", "error", "debug"] as const) {
  console[m] = (...a: unknown[]) => void said.push(a.map(String).join(" "));
}
const realStderrWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = ((chunk: unknown) => {
  said.push(String(chunk));
  return true;
}) as typeof process.stderr.write;
const out = (line: string) => realStderrWrite(`${line}\n`);

const noSecret = (what: string, text: string) => {
  assert.ok(!text.includes(FAKE), `${what} carries the token`);
  assert.ok(!text.includes(B64), `${what} carries the token's base64`);
};

async function main() {
  const { isRepoMissing, repoLabel, repoMissingText, saysRepoMissing, REPO_MISSING } =
    await import("../../src/lib/git-repo-missing");
  const { ensureBoxWorkspace } = await import("../../src/lib/agent-execution/box-workspace");
  const { dispatchLaunchDir } = await import("../../desktop/src/main/lane-workspace");
  const { decideAutoReimplement } = await import("../../src/lib/feedback/auto-reimplement-policy");
  const { isTokenRefusal } = await import("../../src/lib/git-token-refused");

  let n = 0;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    said.length = 0;
    await fn();
    n++;
    out(`  ✓ ${name}`);
  };

  out("git-repo-missing");

  await check("what git, ssh and gh say for a missing or hidden repository", () => {
    for (const text of [
      "remote: Repository not found.\nfatal: repository 'https://github.com/bitbaum/nerd.git/' not found",
      "ERROR: Repository not found.\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.",
      "fatal: repository '/srv/git/nerd.git' does not exist",
      "fatal: unable to access 'https://gitea.example/x/y.git/': The requested URL returned error: 404",
      "fatal: unable to access 'https://github.com/x/y.git/': The requested URL returned error: 403",
      "GraphQL: Could not resolve to a Repository with the name 'bitbaum/nerd'. (repository)",
      "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    ]) {
      assert.ok(isRepoMissing(text), text);
    }
  });

  await check("other failures are not called a missing repository", () => {
    for (const text of [
      "fatal: Authentication failed for 'https://github.com/x/y.git/'",
      "fatal: unable to access 'https://github.com/x/y.git/': Could not resolve host: github.com",
      "error: RPC failed; curl 56 Recv failure: Connection reset by peer",
      "fatal: destination path 'nerd' already exists and is not an empty directory.",
      null,
      "",
    ]) {
      assert.ok(!isRepoMissing(text), String(text));
    }
    // A refused token stays the token's problem, checked first in runAuthedGit.
    assert.ok(isTokenRefusal("remote: Invalid username or token."));
    assert.ok(!isRepoMissing("remote: Invalid username or token."));
  });

  await check("the repository is named without credentials, from any URL shape", () => {
    assert.equal(repoLabel("https://github.com/bitbaum/nerd.git"), "github.com/bitbaum/nerd");
    assert.equal(repoLabel("https://github.com/bitbaum/nerd/"), "github.com/bitbaum/nerd");
    assert.equal(repoLabel("git@github.com:bitbaum/nerd.git"), "github.com/bitbaum/nerd");
    assert.equal(
      repoLabel(`https://x-access-token:${FAKE}@github.com/bitbaum/nerd.git`),
      "github.com/bitbaum/nerd",
    );
    assert.equal(repoLabel(""), null);
  });

  await check("the text says what is wrong and both fixes", () => {
    const text = repoMissingText({
      repoUrl: "https://github.com/bitbaum/nerd.git",
      doing: "cloning https://github.com/bitbaum/nerd.git",
      project: "nerd",
    });
    assert.ok(text.startsWith(`${REPO_MISSING} while cloning`), text);
    assert.match(text, /github\.com\/bitbaum\/nerd does not exist/);
    assert.match(text, /cannot see it/);
    assert.match(text, /change its GitHub address in Settings → Your projects/);
    assert.match(text, /create github\.com\/bitbaum\/nerd on GitHub/);
    assert.ok(saysRepoMissing(text));
    assert.ok(saysRepoMissing(`The agent stopped before finishing: ${text}`));
    assert.ok(!saysRepoMissing('no checkout of "nerd" on this builder: timeout'));
  });

  await check("no retry: the policy reads it as a workspace problem, not auth", () => {
    const text = repoMissingText({ repoUrl: "https://github.com/bitbaum/nerd", doing: "cloning" });
    assert.deepEqual(decideAutoReimplement(text, {}), { retry: false, reason: "needs-workspace" });
  });

  let cloneError = "";
  await check("the real clone path: ensureBoxWorkspace throws the clear text", async () => {
    let thrown: Error | null = null;
    try {
      await ensureBoxWorkspace("nerd", "/home/g/dev/nerd-not-on-this-machine", {
        gitUrl: "https://github.com/bitbaum/nerd",
        token: FAKE,
      });
    } catch (e) {
      thrown = e as Error;
    }
    assert.ok(thrown, "a clone of a missing repository must fail");
    cloneError = thrown.message;
    assert.ok(saysRepoMissing(cloneError), cloneError);
    assert.match(cloneError, /github\.com\/bitbaum\/nerd does not exist/);
    assert.ok(!/no checkout|Command failed/.test(cloneError), cloneError);
    noSecret("the thrown error", `${thrown.message}\n${thrown.stack ?? ""}`);
    noSecret("the console", said.join("\n"));
  });

  await check("the desktop runner refuses with that text, not 'no checkout'", async () => {
    const got = await dispatchLaunchDir("nerd", "/home/g/dev/nerd", "run-1", {
      baseDir: async () => {
        throw new Error(cloneError);
      },
      worktreeEveryRun: false,
      exists: () => false,
    } as never);
    assert.equal(got.kind, "refused");
    assert.equal((got as { error: string }).error, cloneError);
  });

  await check("any other checkout failure is still 'no checkout', and redacted", async () => {
    const got = await dispatchLaunchDir("nerd", "/home/g/dev/nerd", "run-1", {
      baseDir: async () => {
        throw new Error(
          `Command failed: git -c http.https://github.com/.extraheader=AUTHORIZATION: basic ${B64} clone x`,
        );
      },
      worktreeEveryRun: false,
      exists: () => false,
    } as never);
    assert.equal(got.kind, "refused");
    const error = (got as { error: string }).error;
    assert.match(error, /^no checkout of "nerd" on this builder: /);
    assert.match(error, /nothing was launched here$/);
    noSecret("the refusal", error);
  });

  out(`\n${n} checks passed`);
}

main()
  .catch((e) => {
    process.stderr.write = realStderrWrite;
    out(
      String(e instanceof Error ? e.stack : e)
        .split(FAKE)
        .join("[fake]")
        .split(B64)
        .join("[b64]"),
    );
    process.exitCode = 1;
  })
  .finally(() => rmSync(root, { recursive: true, force: true }));
