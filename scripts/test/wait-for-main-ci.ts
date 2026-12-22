/**
 * Deploy waits for main's CI before it builds. The wait runs before checkout,
 * so it must name the repository; and it must poll while CI is still going,
 * not fail the first time GitHub has no answer yet.
 *
 * Run: npx tsx scripts/test/wait-for-main-ci.ts
 */
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { spawnSync } from "child_process";

const ROOT = join(__dirname, "..", "..");
const SCRIPT = join(ROOT, "scripts/ci/wait-for-main-ci.sh");
const DEPLOY = readFileSync(join(ROOT, ".github/workflows/deploy.yml"), "utf8");

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? `\n    ${detail}` : ""}`);
  }
}

console.log("wait-for-main-ci:");

const waitAt = DEPLOY.indexOf("Wait until main's fast gate is green");
const checkoutAt = DEPLOY.indexOf("actions/checkout@v7");
check("Deploy still waits for main's CI", waitAt >= 0);
check(
  "the wait names the repository",
  /GH_REPO:\s*\$\{\{\s*github\.repository\s*\}\}/.test(DEPLOY) &&
    DEPLOY.includes("scripts/ci/wait-for-main-ci.sh"),
  "gh must be told the repository; inferring it from git is what failed the ship",
);
check(
  "checkout comes first, so the wait script is on disk",
  checkoutAt >= 0 && waitAt > checkoutAt,
);

function runWait(ghBody: string, extraEnv: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "wait-ci-"));
  const gh = join(dir, "gh");
  writeFileSync(gh, `#!/usr/bin/env bash\n${ghBody}\n`);
  chmodSync(gh, 0o755);
  return spawnSync("bash", [SCRIPT, "abc123"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      GH_REPO: "bitbaum/loki",
      WAIT_TRIES: "3",
      WAIT_SLEEP: "0",
      ...extraEnv,
    },
  });
}

const green = runWait(`echo '[{"status":"completed","conclusion":"success","event":"push"}]'`);
check("a green CI run lets Deploy build", green.status === 0, green.stderr || green.stdout);

const pendingThenGreen = runWait(`
  n=$(cat "$0.n" 2>/dev/null || echo 0)
  n=$((n+1))
  echo "$n" > "$0.n"
  if [ "$n" -lt 2 ]; then
    echo '[{"status":"in_progress","conclusion":"","event":"push"}]'
  else
    echo '[{"status":"completed","conclusion":"success","event":"push"}]'
  fi
`);
check(
  "a pending CI run is waited for, then accepted",
  pendingThenGreen.status === 0 && /waiting for CI/.test(pendingThenGreen.stdout),
  pendingThenGreen.stderr || pendingThenGreen.stdout,
);

const red = runWait(`echo '[{"status":"completed","conclusion":"failure","event":"push"}]'`);
check("a failed CI run stops Deploy", red.status === 1 && /failed/.test(red.stdout), red.stdout);

const missingRepo = runWait(`echo '[]'`, { GH_REPO: "", GITHUB_REPOSITORY: "" });
check(
  "without a repository name the wait refuses to guess",
  missingRepo.status === 1 && /GH_REPO is unset/.test(missingRepo.stdout),
  missingRepo.stdout,
);

if (failed) {
  console.error(`wait-for-main-ci: ${failed} failure(s)`);
  process.exit(1);
}
console.log("wait-for-main-ci: ok");
