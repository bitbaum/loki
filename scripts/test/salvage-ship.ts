/**
 * What Loki does with a dead agent's work, and what it says when the work
 * cannot leave the builder (DLE-11 item 27b).
 *
 * On 2026-12-05 21:15 UTC a lane was closed and its salvage ran
 * `git push -u origin HEAD:dle11-work`. The remote's push address was a
 * freeze (`no-push://…`), the push failed, and the journal held one line that
 * named the command and not the cause. The branch was also the wrong one: the
 * lane worked on `dle11-work` and shipped as `dle11/terminal-redesign`.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  commandFailure,
  pushIsBlocked,
  salvagePushBranch,
  salvageSentence,
} from "../../src/lib/salvage-plan";
import { RUN_QUESTION_MAX_CHARS } from "../../src/lib/run-progress";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const dir = mkdtempSync(join(tmpdir(), "loki-salvage-"));
// Git fixtures must not inherit a hook's repository (scripts/test-unit.ts).
const gitEnv: NodeJS.ProcessEnv = { ...process.env };
for (const k of Object.keys(gitEnv)) if (k.startsWith("GIT_")) delete gitEnv[k];
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: {
      ...gitEnv,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.test",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** A bare remote with one commit on main, and a clone of it on a lane branch. */
function fixture(name: string): { remote: string; work: string } {
  const remote = join(dir, `${name}-remote.git`);
  const seed = join(dir, `${name}-seed`);
  const work = join(dir, `${name}-work`);
  mkdirSync(seed, { recursive: true });
  git(seed, "init", "-q", "-b", "main");
  writeFileSync(join(seed, "a.txt"), "a\n");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "first");
  execFileSync("git", ["clone", "-q", "--bare", seed, remote], { env: gitEnv });
  execFileSync("git", ["clone", "-q", remote, work], { env: gitEnv });
  git(work, "checkout", "-q", "-b", "dle11-work");
  writeFileSync(join(work, "b.txt"), "the agent's work\n");
  return { remote, work };
}

async function main() {
  await check("the branch pushed is the one the lane ships as", () => {
    const def = "main";
    assert.equal(
      salvagePushBranch({
        branch: "dle11-work",
        upstream: "dle11/terminal-redesign",
        defaultBranch: def,
      }),
      "dle11/terminal-redesign",
    );
    assert.equal(
      salvagePushBranch({ branch: "dle11-work", upstream: null, defaultBranch: def }),
      "dle11-work",
    );
    // A branch made from main tracks main: that is its base, never its target.
    assert.equal(
      salvagePushBranch({ branch: "dle11-work", upstream: "main", defaultBranch: def }),
      "dle11-work",
    );
    assert.equal(salvagePushBranch({ branch: "main", upstream: "main", defaultBranch: def }), null);
    assert.equal(salvagePushBranch({ branch: null, upstream: null, defaultBranch: def }), null);
  });

  await check("a push address that is a stop sign is recognised; a real one is not", () => {
    assert.equal(pushIsBlocked("no-push://github-freeze-2026-12-01-ask-G"), true);
    assert.equal(pushIsBlocked("https://github.com/bitbaum/loki.git"), false);
    assert.equal(pushIsBlocked("git@github.com:bitbaum/loki.git"), false);
    assert.equal(pushIsBlocked("ssh://git@github.com/bitbaum/loki.git"), false);
    assert.equal(pushIsBlocked("/srv/git/loki.git"), false);
    assert.equal(pushIsBlocked(""), false);
    assert.equal(pushIsBlocked(null), false);
  });

  await check("the journal gets what git said, without the token", () => {
    const e = Object.assign(
      new Error("Command failed: git -C /w push -u origin HEAD:refs/heads/dle11-work"),
      {
        stderr:
          "remote: Permission to bitbaum/loki.git denied to x.\nfatal: unable to access 'https://x-access-token:ghp_abcdefgh12345678@github.com/bitbaum/loki.git/': The requested URL returned error: 403\n",
      },
    );
    const text = commandFailure(e);
    assert.match(text, /Permission to bitbaum\/loki\.git denied/);
    assert.match(text, /error: 403/);
    assert.doesNotMatch(text, /ghp_|x-access-token/);
    assert.doesNotMatch(text, /^Command failed/, "the cause, not the command");
    // No stderr: the message is all there is.
    assert.equal(commandFailure(new Error("spawn gh ENOENT")), "spawn gh ENOENT");
    assert.equal(commandFailure(Object.assign(new Error("x"), { stderr: "  " })), "x");
  });

  await check("a run's reason says where the work is when it was not pushed", () => {
    const why = "the agent process was killed";
    assert.equal(salvageSentence(why, null), why);
    assert.equal(
      salvageSentence(why, { url: "https://github.com/bitbaum/loki/pull/1785" }),
      `${why}; Loki opened https://github.com/bitbaum/loki/pull/1785 with its changes`,
    );
    const kept = salvageSentence(why, {
      url: null,
      kept: {
        branch: "dle11-work",
        sha: "aca705a4",
        why: "pushes to this repository are switched off (no-push://github-freeze-2026-12-01-ask-G)",
      },
    });
    assert.match(kept, /kept on the builder on branch dle11-work \(aca705a4\), not pushed/);
    assert.match(kept, /switched off/);
    assert.ok(kept.length <= RUN_QUESTION_MAX_CHARS, "it fits a run's reason");
    const long = salvageSentence(why, {
      url: null,
      kept: { branch: "b", sha: "1", why: "x".repeat(900) },
    });
    assert.ok(long.length <= RUN_QUESTION_MAX_CHARS);
  });

  // The runner's own salvage, against real repositories. `gh` is replaced by
  // one that fails with a known line, so nothing here reaches the network.
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'gh: no such host in this test' >&2\nexit 1\n", {
    mode: 0o755,
  });
  const savedPath = process.env.PATH;
  const savedHome = process.env.HOME;
  process.env.PATH = `${bin}:${savedPath}`;
  // No runner token: the salvage works with what is on disk.
  process.env.HOME = join(dir, "home");
  mkdirSync(process.env.HOME, { recursive: true });
  for (const k of Object.keys(process.env)) if (k.startsWith("GIT_")) delete process.env[k];
  const { salvageShip } = await import("../../desktop/src/main/salvage-ship");
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void warnings.push(a.map(String).join(" "));

  try {
    await check(
      "a frozen remote: the work is committed, kept, and the journal says why",
      async () => {
        const { remote, work } = fixture("frozen");
        git(
          work,
          "remote",
          "set-url",
          "--push",
          "origin",
          "no-push://github-freeze-2026-12-01-ask-G",
        );
        warnings.length = 0;
        const outcome = await salvageShip("loki~f12a2a6c", work, "f12a2a6c-cd5f-483f-b93e");
        assert.equal(outcome?.url, null);
        assert.equal(outcome?.kept?.branch, "dle11-work");
        assert.match(outcome?.kept?.why ?? "", /switched off \(no-push:\/\/github-freeze/);
        // Committed, so it survives the work folder; and nowhere on the remote.
        assert.equal(git(work, "status", "--porcelain"), "");
        assert.equal(git(work, "log", "-1", "--format=%an"), "Loki builder");
        assert.equal(outcome?.kept?.sha, git(work, "rev-parse", "--short", "HEAD"));
        assert.equal(git(remote, "for-each-ref", "--format=%(refname)"), "refs/heads/main");
        assert.equal(warnings.length, 1);
        assert.match(
          warnings[0],
          /\[salvage\] loki~f12a2a6c run f12a2a6c.*pushing dle11-work failed/,
        );
        assert.match(warnings[0], /dle11-work [0-9a-f]{7,}/);
        assert.match(warnings[0], /no-push:\/\/github-freeze/);
      },
    );

    await check(
      "the push goes to the lane's remote branch, and a failure after it is logged with stderr",
      async () => {
        const { remote, work } = fixture("named");
        // The lane said where it ships: its local name is not its remote one.
        git(work, "config", "branch.dle11-work.remote", "origin");
        git(work, "config", "branch.dle11-work.merge", "refs/heads/dle11/terminal-redesign");
        warnings.length = 0;
        const outcome = await salvageShip("loki~f12a2a6c", work, "f12a2a6c-cd5f-483f-b93e");
        const refs = git(remote, "for-each-ref", "--format=%(refname)").split("\n");
        assert.deepEqual(refs.sort(), ["refs/heads/dle11/terminal-redesign", "refs/heads/main"]);
        assert.equal(
          git(remote, "rev-parse", "refs/heads/dle11/terminal-redesign"),
          git(work, "rev-parse", "HEAD"),
        );
        // The pull request could not be opened here: said, with gh's own words.
        assert.equal(outcome?.url, null);
        assert.match(outcome?.kept?.why ?? "", /gh: no such host in this test/);
        assert.match(warnings[0], /opening a pull request for dle11\/terminal-redesign failed/);
        assert.match(warnings[0], /gh: no such host in this test/);
      },
    );

    await check("a push that git refuses is logged with git's own words", async () => {
      const { work } = fixture("refused");
      git(work, "remote", "set-url", "--push", "origin", join(dir, "no-such-remote.git"));
      warnings.length = 0;
      const outcome = await salvageShip("loki~f12a2a6c", work, "f12a2a6c-cd5f-483f-b93e");
      assert.equal(outcome?.url, null);
      assert.match(outcome?.kept?.why ?? "", /does not appear to be a git repository|not found/i);
      assert.doesNotMatch(outcome?.kept?.why ?? "", /^Command failed/);
      assert.match(warnings[0], /pushing dle11-work failed/);
    });

    await check("nothing to ship: nothing done, nothing said", async () => {
      const { work } = fixture("clean");
      rmSync(join(work, "b.txt"));
      warnings.length = 0;
      assert.equal(await salvageShip("loki~f12a2a6c", work, "f12a2a6c"), null);
      assert.equal(warnings.length, 0);
    });
  } finally {
    console.warn = warn;
    process.env.PATH = savedPath;
    process.env.HOME = savedHome;
  }

  rmSync(dir, { recursive: true, force: true });
  console.log(`\nsalvage-ship: ${n} checks passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
