/**
 * A failing clone and a failing fetch on the box runner leak no credential:
 * not on git's argv, not in the console (the journal), not in the thrown
 * error, not in what would be written as the run's failure.
 *
 * 2026-12-13, run 7c27782b: a failing `git clone` put "Command failed: git -c
 * http.https://github.com/.extraheader=AUTHORIZATION: basic <b64> clone …"
 * into orchestration_runs.payload, pending_commands.result, run_events.detail,
 * the UI and an alert. This runs the real clone path (ensureBoxWorkspace,
 * startRunBranch) with a fake token against a repository that does not exist.
 * No network: a GIT_CONFIG insteadOf rewrites github.com to a missing local
 * folder, and a `git` wrapper on PATH records every argv it is given.
 * Run: npx tsx scripts/test/git-auth-failing-clone.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FAKE = "gho_FAKE0000000000000000000000000000";
const B64 = Buffer.from(`x-access-token:${FAKE}`).toString("base64");

const root = mkdtempSync(join(tmpdir(), "git-auth-leak-"));
const bin = join(root, "bin");
const argvLog = join(root, "argv.log");
mkdirSync(bin);
mkdirSync(join(root, "home"));
const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
writeFileSync(
  join(bin, "git"),
  `#!/bin/sh
printf '%s\\n' "$*" >> "${argvLog}"
if [ -n "$FAKE_GIT_REFUSE" ]; then
  echo "remote: Invalid username or token. Password authentication is not supported for Git operations." >&2
  echo "fatal: Authentication failed for 'https://github.com/x/y.git/'" >&2
  exit 128
fi
exec "${realGit}" "$@"
`,
);
chmodSync(join(bin, "git"), 0o755);

// Before box-workspace is imported: its dev root and claude-prep's home are read then.
process.env.HOME = join(root, "home");
process.env.LOKI_BOX_DEV_ROOT = join(root, "dev");
process.env.PATH = `${bin}:${process.env.PATH}`;
process.env.GIT_CONFIG_COUNT = "1";
process.env.GIT_CONFIG_KEY_0 = `url.${join(root, "nowhere")}/.insteadOf`;
process.env.GIT_CONFIG_VALUE_0 = "https://github.com/";
process.env.GIT_TERMINAL_PROMPT = "0";

// Everything the process says: console (the journal) and raw stderr.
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

const leaks = (what: string, text: string) => {
  assert.ok(!text.includes(FAKE), `${what} carries the token`);
  assert.ok(!text.includes(B64), `${what} carries the token's base64`);
};

async function main() {
  const { ensureBoxWorkspace, startRunBranch } =
    await import("../../src/lib/agent-execution/box-workspace");
  const { guardSinkRow, redactSecrets } = await import("../../src/lib/secret-redact");
  const { PUSH_TOKEN_REFUSED } = await import("../../src/lib/git-token-refused");
  let n = 0;
  const check = async (name: string, fn: () => Promise<void>) => {
    said.length = 0;
    writeFileSync(argvLog, "");
    await fn();
    n++;
    out(`  ✓ ${name}`);
  };

  /** What pty-runtime and the server write for a dispatch that failed here. */
  const runFailureRows = (reason: string) => {
    // pty-runtime: `no checkout of "<project>" on this builder: ${reason}`
    const error = `no checkout of "nerd" on this builder: ${reason}`;
    return JSON.stringify([
      guardSinkRow("pending_commands", { result: { ok: false, error } }),
      guardSinkRow("orchestration_runs", {
        payload: { error: `Dispatch failed before the prompt reached the agent: ${error}` },
      }),
      guardSinkRow("run_events", { detail: { reason: error } }),
      guardSinkRow("alerts", { description: error }),
      redactSecrets(error),
    ]);
  };

  out("git-auth-failing-clone");

  await check(
    "a failing clone: no token in argv, console, the error or the run's failure",
    async () => {
      let thrown: Error | null = null;
      try {
        await ensureBoxWorkspace("nerd", "/home/g/dev/nerd-not-on-this-machine", {
          gitUrl: "https://github.com/x/y.git",
          token: FAKE,
        });
      } catch (e) {
        thrown = e as Error;
      }
      assert.ok(thrown, "the clone of a repository that does not exist must fail");
      const argv = readFileSync(argvLog, "utf8");
      assert.match(
        argv,
        /^clone --depth 50 https:\/\/github\.com\/x\/y\.git /m,
        "the real clone ran",
      );
      leaks("git's argv", argv);
      leaks("the console", said.join("\n"));
      leaks("the thrown error", `${thrown.message}\n${thrown.stack ?? ""}`);
      leaks("the run's failure rows", runFailureRows(thrown.message));
      // The repository is not there: the failure says so and how to fix it,
      // not git's raw words (Dev Nerd, bitbaum/nerd).
      assert.match(
        thrown.message,
        /^Repository not found while cloning https:\/\/github\.com\/x\/y\.git: The repository github\.com\/x\/y does not exist/,
      );
    },
  );

  await check("a refused token reads 'GitHub refused the push token'", async () => {
    process.env.FAKE_GIT_REFUSE = "1";
    let thrown: Error | null = null;
    try {
      await ensureBoxWorkspace("nerd-refused", "/home/g/dev/nope", {
        gitUrl: "https://github.com/x/y.git",
        token: FAKE,
      });
    } catch (e) {
      thrown = e as Error;
    } finally {
      delete process.env.FAKE_GIT_REFUSE;
    }
    assert.ok(thrown);
    assert.ok(thrown.message.startsWith(PUSH_TOKEN_REFUSED), thrown.message);
    leaks("the console", said.join("\n"));
    leaks("git's argv", readFileSync(argvLog, "utf8"));
  });

  // An existing checkout whose origin is "GitHub" (rewritten to nowhere).
  const existing = join(root, "dev", "nerd-existing");
  mkdirSync(existing, { recursive: true });
  execFileSync(realGit, ["init", "-q", existing]);
  execFileSync(realGit, ["-C", existing, "remote", "add", "origin", "https://github.com/x/y.git"]);

  await check("a failing fetch/sync: no token in argv, console or the result", async () => {
    const dir = await ensureBoxWorkspace("nerd-existing", "", {
      gitUrl: "https://github.com/x/y.git",
      token: FAKE,
    });
    assert.equal(dir, existing, "a sync failure is logged, not thrown");
    const argv = readFileSync(argvLog, "utf8");
    assert.match(argv, /fetch --depth 50 origin/, "the real fetch ran");
    leaks("git's argv", argv);
    const logged = said.join("\n");
    assert.match(logged, /\[box-prepare\] git sync failed for/);
    leaks("the console", logged);
  });

  await check("a failing run-branch fetch: no token in argv or console", async () => {
    const branch = startRunBranch(existing, "7c27782b-0000-0000-0000-000000000000", FAKE);
    assert.equal(branch, null);
    const argv = readFileSync(argvLog, "utf8");
    assert.match(argv, /fetch --depth 50 origin/);
    leaks("git's argv", argv);
    const logged = said.join("\n");
    assert.match(logged, /\[box-prepare\] could not start/);
    leaks("the console", logged);
  });

  await check("the token still reaches git, in its environment", async () => {
    // A git that prints its own config shows the header arrived: auth works
    // exactly as with -c, only not on the command line.
    const { gitAuthEnv } = await import("../../src/lib/git-auth-env");
    const shown = execFileSync(
      realGit,
      ["config", "--get-all", "http.https://github.com/.extraheader"],
      {
        // Outside any repository: in CI, actions/checkout writes its own
        // AUTHORIZATION extraheader into the checkout's .git/config, which
        // would show up here as a second line.
        cwd: tmpdir(),
        env: gitAuthEnv(FAKE),
        encoding: "utf8",
      },
    ).trim();
    assert.equal(shown, `AUTHORIZATION: basic ${B64}`);
  });

  out(`\n${n} checks passed`);
}

main()
  .catch((e) => {
    process.stderr.write = realStderrWrite;
    // Redacted even here: a failing assertion must not print the fake either.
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
