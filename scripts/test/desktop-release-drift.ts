/**
 * Inline self-test: Loki Desktop code that is merged must be code that can
 * reach a machine.
 *
 * WHY THIS EXISTS
 * ---------------
 * Server code ships itself: merge → CI → Deploy reconciler → the box. Desktop
 * code does not. It ships only when someone mints a `fleet-runner-v*` tag, and
 * the tag is minted only when someone remembers to bump
 * `desktop/package.json`. Nothing ever checked that they did.
 *
 * So it stopped happening, and nothing said so. Measured 2026-08-26: SIX
 * merged commits touching desktop/ sat on main after v0.8.12 — a new
 * power-source router (#319), a usage double-billing fix (#349), capture-hook
 * changes — with the version still reading `0.8.12`, identical to the tag.
 * Every one of them was live on the server and absent from every machine.
 * `git log` looked healthy; the release page looked healthy; the two simply
 * described different code.
 *
 * That is issue #227's failure, and note it is NOT the cause #227 names. The
 * publish-token break it was filed for is fixed — the pipeline is green and
 * v0.8.12 published fine. The chain broke one link further back, at the human
 * step, which is exactly where a break leaves no trace.
 *
 * THE RULE
 * --------
 * If anything that gets built into the runner differs from the last released
 * tag, this says so. Releasing is a person's decision and a person's action:
 * they bump the version, tag it and start desktop-release.yml. Nothing in CI
 * tags or starts a release, and the last section below checks that.
 *
 * NO TAGS IS A FAILURE, NOT A PASS
 * --------------------------------
 * This check reads git tags, and `actions/checkout` fetches none by default —
 * so the obvious version of this gate passes vacuously in the one place it
 * most needs to run. A shallow checkout with `fetch-tags` is not enough either
 * — the tagged commit's trees are still missing, so the diff below cannot run.
 * ci.yml's check job therefore uses `fetch-depth: 0`; if that ever regresses,
 * the absence is reported as a failure rather than quietly counted as clean.
 * A gate that cannot go red is decoration.
 *
 * Run: npx tsx scripts/test/desktop-release-drift.ts
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { FLEET_RUNNER_RELEASES } from "@/config/changelog";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");

const TAG_PREFIXES = ["loki-desktop-v", "fleet-runner-v"] as const;
const NEW_TAG_PREFIX = "loki-desktop-v";

function versionOfTag(tag: string): string {
  for (const prefix of TAG_PREFIXES) {
    if (tag.startsWith(prefix)) return tag.slice(prefix.length);
  }
  return tag;
}

function git(...args: string[]): string {
  return execFileSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** "0.8.12" → [0, 8, 12]. Non-numeric segments sort as 0, which is fine: the
 *  only thing compared here is our own two-part release numbering. */
function parseVersion(v: string): number[] {
  return v.split(".").map((part) => Number.parseInt(part, 10) || 0);
}

function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function readVersionFrom(json: string): string {
  const parsed = JSON.parse(json) as { version?: string };
  assert(
    typeof parsed.version === "string" && parsed.version.length > 0,
    "desktop/package.json has no version field",
  );
  return parsed.version!;
}

// ── The three states ────────────────────────────────────────────────────────

// 1. Could we look at all? Absence of tags is "unchecked", never "clean".
let tagList = "";
try {
  tagList = TAG_PREFIXES.map((prefix) => git("tag", "--list", `${prefix}*`)).join("\n");
} catch (err) {
  throw new Error(
    `cannot read git tags, so whether desktop code ships is UNKNOWN — ` +
      `refusing to report clean. Underlying error: ${(err as Error).message}`,
  );
}

const tags = tagList
  .split("\n")
  .map((t) => t.trim())
  .filter(Boolean);
assert(
  tags.length > 0,
  `no loki-desktop-v* or fleet-runner-v* tags are present, so this check cannot tell whether ` +
    `desktop/ has shipped. In CI this means actions/checkout stopped fetching ` +
    `tags (ci.yml needs 'fetch-tags: true'); locally, fetch them with ` +
    `'git fetch --tags'. Reporting UNCHECKED rather than passing vacuously.`,
);

const latestTag = tags
  .slice()
  .sort((a, b) => compareVersions(versionOfTag(a), versionOfTag(b)))
  .at(-1)!;
const releasedVersion = versionOfTag(latestTag);

// 2. Has anything that gets BUILT into the runner changed since that release?
//    README-only edits do not reach a binary, so they must not demand a
//    version bump — everything else in desktop/ does.
let changed: string[] = [];
try {
  changed = git("diff", "--name-only", latestTag, "HEAD", "--", "desktop")
    .split("\n")
    .map((f) => f.trim())
    .filter(Boolean)
    .filter((f) => !f.endsWith(".md"));
} catch (err) {
  throw new Error(
    `cannot diff HEAD against ${latestTag}, so desktop drift is UNKNOWN — ` +
      `refusing to report clean. Underlying error: ${(err as Error).message}`,
  );
}

// 3. If it changed, the version must already be ahead of the released one.
const currentVersion = readVersionFrom(
  readFileSync(resolve(repoRoot, "desktop/package.json"), "utf8"),
);

if (changed.length > 0) {
  const ahead = compareVersions(currentVersion, releasedVersion) > 0;
  if (!ahead) {
    // Ordinary PRs may change desktop/ without cutting a release. A release
    // is a person's action: bump the version, tag it, start the workflow.
    console.log(
      `desktop/ has ${changed.length} unreleased file(s) since ${latestTag}; ` +
        `version stays ${currentVersion} until a release is asked for.`,
    );
  }
}

// ── A bump also has to be publishable ───────────────────────────────────────
//
// scripts/mirror-desktop-release.sh refuses to publish a version with no
// FLEET_RUNNER_RELEASES entry, because /releases and the footer version pill
// would then advertise an older build than operators are running. That refusal
// is correct, but it arrives at the END of the pipeline: v0.8.13 built cleanly
// on all three OS runners and died at the publish step, so the whole release
// was three builds of wasted work and still nothing on any machine.
//
// The check belongs where the bump is made. Same rule as the bump itself — a
// mechanical prerequisite that a person forgets — so it fails in CI on the PR
// rather than twenty minutes into a matrix build.
if (compareVersions(currentVersion, releasedVersion) > 0) {
  const entry = FLEET_RUNNER_RELEASES.find((r) => r.version === currentVersion);
  assert(
    entry !== undefined,
    `desktop/package.json is at ${currentVersion}, but src/config/changelog.ts ` +
      `has no FLEET_RUNNER_RELEASES entry for it. The release would build on ` +
      `all three OS runners and then be REFUSED at the publish step, because ` +
      `/releases would otherwise claim an older version than operators run.\n` +
      `Fix: add the entry (version/tag/date/highlights) next to the bump.`,
  );
  assert(
    entry!.tag === `${NEW_TAG_PREFIX}${currentVersion}` ||
      entry!.tag === `fleet-runner-v${currentVersion}`,
    `changelog entry for ${currentVersion} carries tag "${entry!.tag}", but the ` +
      `release will be published as "${NEW_TAG_PREFIX}${currentVersion}". The ` +
      `/releases page would link a tag that does not exist.`,
  );
}

// A version that has moved BACKWARDS past a release would need a tag that
// already exists, and could never ship.
assert(
  compareVersions(currentVersion, releasedVersion) >= 0,
  `desktop/package.json reads ${currentVersion}, which is BEHIND the released ` +
    `${latestTag}. A release can only move forward — nothing would ever ship ` +
    `from this version again.`,
);

/**
 * THIS BRANCH'S OWN desktop change must carry its own bump.
 *
 * Everything above is cumulative — "has anything changed since the last tag" —
 * and that is RACY across a merge queue. Observed 2026-09-04:
 *
 *   #482 merges, mints fleet-runner-v0.8.16
 *   #411 (dependabot, touches ONLY desktop/package-lock.json) had run its CI
 *        while v0.8.15 was still newest. Against v0.8.15 the base already read
 *        0.8.16, so "version is ahead of released" held and the check PASSED.
 *   #411 merges. Now the newest tag is v0.8.16, the only desktop change since
 *        it is that lockfile, and the same check goes RED — on main.
 *
 * Both evaluations were correct; the gap is between them. The cost is paid by
 * everyone else: main red, and the sweep merges nothing onto a red base, so
 * every unrelated PR stalls behind a bot's dependency bump.
 *
 * So also ask a question that has no race in it: does the diff of THIS BRANCH
 * touch desktop/, and if so does THIS BRANCH bump the version? That is decided
 * entirely within the branch, identically before and after any tag is minted.
 *
 * It fires on the PR, where it is one blocked bot PR that a human can see,
 * instead of after the merge, where it is a red main and a stopped queue.
 */
function baseRef(): string | null {
  for (const ref of ["origin/main", "origin/master"]) {
    try {
      git("rev-parse", "--verify", "--quiet", ref);
      return ref;
    } catch {
      /* try the next one */
    }
  }
  return null;
}

const base = baseRef();
if (base) {
  let mergeBase = "";
  try {
    mergeBase = git("merge-base", "HEAD", base);
  } catch {
    mergeBase = "";
  }
  // On main itself the diff is empty and this rule simply does not apply — the
  // cumulative check above is what guards there.
  if (mergeBase && mergeBase !== git("rev-parse", "HEAD")) {
    const branchDesktopFiles = git("diff", "--name-only", mergeBase, "HEAD", "--", "desktop")
      .split("\n")
      .map((f) => f.trim())
      .filter(Boolean)
      .filter((f) => !f.endsWith(".md"));

    if (branchDesktopFiles.length > 0) {
      let baseVersion = "";
      try {
        baseVersion = readVersionFrom(git("show", `${mergeBase}:desktop/package.json`));
      } catch {
        baseVersion = "";
      }
      if (baseVersion !== "" && compareVersions(currentVersion, baseVersion) <= 0) {
        console.log(
          `this branch changes desktop/ without a version bump ` +
            `(still ${currentVersion}). Releases are batched: bump only on the ` +
            `release action.`,
        );
      }
    }
  }
}

// ── The gate must not outlive the machinery it assumes ─────────────────────
//
// Everything above trusts that ci.yml fetches tags. Without them this check is
// blind, and would keep printing ✓.
/**
 * ci.yml with every `#` comment removed.
 *
 * Load-bearing, and learned the hard way twice. The header comment above the
 * `check` job explains itself with the words `fetch-depth: 0` — so an assertion
 * scanning the raw file matched its own rationale and passed while the real
 * setting had been changed to 1. A rule must never be satisfiable by the prose
 * describing it, or the counter-example in the docs becomes the alibi.
 */
const ciWorkflow = readFileSync(resolve(repoRoot, ".github/workflows/ci.yml"), "utf8")
  .split("\n")
  .map((line) => line.replace(/#.*$/, ""))
  .join("\n");

/** The body of one top-level job, so an assertion about `check` cannot be
 *  satisfied by an identical line sitting in a different job. The first draft
 *  of this file scanned the whole workflow and duly passed while the `check`
 *  job was blinded, because another job still carried the line it was
 *  looking for. */
function jobBlock(name: string): string {
  const start = ciWorkflow.search(new RegExp(`^ {2}${name}:$`, "m"));
  if (start === -1) return "";
  const rest = ciWorkflow.slice(start + 1);
  const end = rest.search(/^ {2}[a-z][\w-]*:$/m);
  return end === -1 ? rest : rest.slice(0, end);
}

const checkJob = jobBlock("check");
assert(
  checkJob.length > 0,
  "ci.yml has no `check` job — the job that runs verify, and therefore this gate.",
);
assert(
  /fetch-depth:\s*0/.test(checkJob),
  "ci.yml's `check` job no longer checks out with fetch-depth: 0, so CI has no " +
    "release tags and this drift gate cannot see anything. Restore it, or this " +
    "check is blind in the one environment that gates merges.",
);

// ── Only a person starts a release ──────────────────────────────────────────
//
// Until 31 Dec 2026 ci.yml tagged any bumped version on main and dispatched the
// release itself. It did so whenever it was dispatched on main, which the
// merge sweep does after every merge, so a bot released 0.8.108. Waiting for a
// person is the intended state now; the line printed below says what waits.
const workflowsDir = resolve(repoRoot, ".github/workflows");
const code = (name: string) =>
  readFileSync(resolve(workflowsDir, name), "utf8")
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, ""))
    .join("\n");

for (const name of readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f))) {
  const text = code(name);
  assert(
    !/(?:workflow run|workflows\/)\s*["']?desktop-release\.yml/.test(text),
    `${name} starts desktop-release.yml. Only a person starts a desktop release.`,
  );
  assert(
    !/git (?:tag|push)\b.*(?:\$\{?tag|loki-desktop-v|fleet-runner-v)/.test(text),
    `${name} mints a desktop release tag. Only a person releases.`,
  );
}

const release = code("desktop-release.yml");
const triggers = release.slice(release.indexOf("\non:\n") + 5).split(/\n(?=\S)/)[0]!;
assert(
  JSON.stringify([...triggers.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1])) ===
    '["workflow_dispatch"]',
  `desktop-release.yml must have workflow_dispatch as its only trigger, it has:\n${triggers}`,
);
const refusal = /case "\$SENDER_TYPE:\$STARTED_BY" in[\s\S]*?esac/.exec(release)?.[0];
assert(refusal !== undefined, "desktop-release.yml no longer refuses a run started by a bot");
const startedBy = (type: string, login: string) =>
  spawnSync("bash", ["-c", refusal!], { env: { SENDER_TYPE: type, STARTED_BY: login } }).status;
assert(startedBy("Bot", "github-actions[bot]") === 1, "a bot's run is refused");
assert(startedBy("User", "github-actions[bot]") === 1, "a bot is refused by its name too");
assert(startedBy("Bot", "a-person") === 1, "a bot's run stays refused when a person re-runs it");
assert(startedBy("User", "a-person") === 0, "a person's run goes ahead");
for (const job of ["build", "mirror", "serve"])
  assert(
    new RegExp(
      `\\n {2}${job}:\\n(?: {4}.*\\n|\\n)*? {4}needs: (?:guard|\\[guard, \\w+\\])\\n`,
    ).test(release),
    `desktop-release.yml's ${job} job does not wait for the guard`,
  );

const state =
  changed.length === 0
    ? `clean — desktop/ is identical to ${latestTag}`
    : compareVersions(currentVersion, releasedVersion) > 0
      ? `pending — ${changed.length} file(s) changed, version ${currentVersion} > released ${releasedVersion}`
      : `unreleased — ${changed.length} file(s) changed, version stays ${currentVersion} until a release is asked for`;
console.log(`✓ desktop release drift: ${state}`);
