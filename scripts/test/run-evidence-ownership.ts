/**
 * Whose pull request is it: the rules after the review of #1643 (2026-11-12).
 *
 * - The fix ledger decided "this run's" by time alone, and on that basis could
 *   merge (auto-ship) or put back into draft a pull request somebody opened on
 *   another branch while the run was open, if the handoff named it.
 * - The evidence window had no end, so an earlier run sharing a branch with a
 *   later one claimed the later run's pull request.
 * - Only the ten newest pull requests were looked at; a busy repository pushed
 *   the run's own one off that page.
 * - Legal branch names with `#` or `+` were dropped.
 * - Evidence recorded before it carried its branch was never checked again.
 *
 * Run: npx tsx scripts/test/run-evidence-ownership.ts
 */
import { build } from "esbuild";
import { readFileSync } from "fs";
import { createRequire } from "module";
import { join } from "path";
import { fetchPrHeadRef, findRepoWorkEvidence } from "@/lib/github-evidence";
import { prCarriesRunWork, prOwnership } from "@/lib/feedback/auto-ship";
import {
  RUN_EVIDENCE_AFTER_FINISH_MS,
  cleanBranchName,
  runBranches,
  runEvidenceUntilMs,
  runHandoffCommit,
  runReportedBranches,
} from "@/lib/run-branches";
import { normalizeRepoWorkEvidence } from "@/lib/repo-evidence";
import { openedDuringRun } from "@/lib/salvage-plan";

let failures = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const RUN = "70d1a78d-1111-4222-8333-444444444444";
const STARTED = "2026-11-12T03:50:00Z";
const GIT_URL = "https://github.com/bitbaum/loki";
const own = runBranches({ id: RUN });
const fresh = { own, reported: true };
const oldRunner = { own, reported: false };

type Pull = { number: number; head: string; created_at: string };
/** GitHub, answering the per-branch pull request query as GitHub does. */
function github(pulls: Pull[], log: string[] = []) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    log.push(url);
    if (url.includes("/pulls?")) {
      const head = decodeURIComponent(url.match(/head=([^&]+)/)?.[1] ?? "").replace(/^[^:]+:/, "");
      const rows = pulls
        .filter((p) => !head || p.head === head)
        .map((p) => ({
          html_url: `${GIT_URL}/pull/${p.number}`,
          title: `pull ${p.number}`,
          created_at: p.created_at,
          user: { type: "User", login: "cato" },
          head: { ref: p.head },
        }));
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    const one = url.match(/\/pulls\/(\d+)$/);
    if (one) {
      const p = pulls.find((x) => x.number === Number(one[1]));
      return p
        ? new Response(JSON.stringify({ head: { ref: p.head } }), { status: 200 })
        : new Response("{}", { status: 404 });
    }
    return new Response("[]", { status: 200 });
  }) as typeof fetch;
}

type Refresh = typeof import("@/lib/feedback/fix-shipping-refresh").refreshFixShipping;
/** The real refreshFixShipping with the database and the token stubbed, and
 *  GitHub answered by `answer`. */
async function refreshWith(
  input: Parameters<Refresh>[0],
  answer: (url: string) => unknown,
): ReturnType<Refresh> {
  const mocks: Record<string, string> = {
    "@/lib/github-org-token":
      "export async function getRepoWriteToken() { return { token: 't', source: 'org' }; } export function lokiKeepsRepo() { return false; }",
    "@/db/queries/user-projects":
      "export async function findCodeCustodyByGitUrl() { return null; }",
    "@/db/queries/orchestration-runs": "export async function stampRunFix() {}",
  };
  const bundled = await build({
    entryPoints: ["src/lib/feedback/fix-shipping-refresh.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "seams",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) =>
            mocks[args.path] ? { path: args.path, namespace: "mock" } : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
            contents: mocks[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  const mod = { exports: {} as { refreshFixShipping: Refresh } };
  const fetchStub = async (url: unknown) =>
    new Response(JSON.stringify(answer(String(url))), { status: 200 });
  new Function("module", "exports", "require", "fetch", bundled.outputFiles[0].text)(
    mod,
    mod.exports,
    createRequire(import.meta.url),
    fetchStub,
  );
  return mod.exports.refreshFixShipping(input);
}

async function main() {
  // ── the ledger ──────────────────────────────────────────────────────────
  await check(
    "the incident: a person's pull request opened during the run is not the run's",
    () => {
      const got = prOwnership({
        prCreatedAt: "2026-11-12T03:58:00Z",
        headRef: "ops/grubenv-repair",
        runStartedAt: STARTED,
        runBranches: fresh,
        namedInHandoff: false,
      });
      assert(!got.runs && !got.mayAct, JSON.stringify(got));
    },
  );

  await check("a handoff naming somebody else's pull request never gets it merged", () => {
    for (const branches of [fresh, oldRunner]) {
      const got = prOwnership({
        prCreatedAt: "2026-11-12T04:05:00Z",
        headRef: "feature/x",
        runStartedAt: STARTED,
        runBranches: branches,
        namedInHandoff: true,
      });
      assert(!got.mayAct, `may merge with reported=${branches.reported}`);
    }
  });

  await check(
    "the agent's own worktree: a pull request it named and opened during the run is its own, never merged by Loki",
    () => {
      // Run 57632eae (2026-11-19): loki#1747 from fix/wake-proxy-requires-socket,
      // a worktree branch the runner never saw; the track said "Nothing reached GitHub".
      const got = prOwnership({
        prCreatedAt: "2026-11-12T04:05:00Z",
        headRef: "fix/wake-proxy-requires-socket",
        runStartedAt: STARTED,
        runBranches: fresh,
        namedInHandoff: true,
      });
      assert(got.runs && !got.mayAct, JSON.stringify(got));
    },
  );

  await check("a runner that reports branches: an unnamed pull request must be on them", () => {
    const got = prOwnership({
      prCreatedAt: "2026-11-12T04:05:00Z",
      headRef: "feature/x",
      runStartedAt: STARTED,
      runBranches: fresh,
      namedInHandoff: false,
    });
    assert(!got.runs, "reported as the run's");
  });

  await check(
    "an older runner: the pull request its handoff names is still shown as its own",
    () => {
      const got = prOwnership({
        prCreatedAt: "2026-11-12T04:05:00Z",
        headRef: "fix/agent-named",
        runStartedAt: STARTED,
        runBranches: oldRunner,
        namedInHandoff: true,
      });
      assert(got.runs && !got.mayAct, JSON.stringify(got));
    },
  );

  await check("the run's own pull request is its own and may be shipped", () => {
    const got = prOwnership({
      prCreatedAt: "2026-11-12T04:05:00Z",
      headRef: "loki/run-70d1a78d",
      runStartedAt: STARTED,
      runBranches: fresh,
      namedInHandoff: false,
    });
    assert(got.runs && got.mayAct, JSON.stringify(got));
  });

  await check(
    "a pull request older than the run, with none of its commits, is not its own even on its branch",
    () => {
      const got = prOwnership({
        prCreatedAt: "2026-11-12T03:00:00Z",
        headRef: "loki/run-70d1a78d",
        runStartedAt: STARTED,
        runBranches: fresh,
        namedInHandoff: true,
      });
      assert(!got.runs && !got.mayAct, JSON.stringify(got));
    },
  );

  // ── an older pull request the run pushed to (solon a31e7059, 1 Jan 2027) ──
  // The commits are solon#794's own, as GitHub lists them.
  const SOLON = {
    runStartedAt: "2027-01-01T08:17:00Z",
    untilMs: runEvidenceUntilMs({ finishedAt: "2027-01-01T08:35:00Z" }),
    commits: [
      { sha: "c247a1985cdeea817de3b8fe95ebe23e94184a0b", at: "2026-12-31T09:13:45Z" },
      { sha: "6efe7be26aa86c60e8e83e7b9420682407740efe", at: "2027-01-01T08:20:28Z" },
      { sha: "eb21616cb296185aea9dabd010f064d450336748", at: "2027-01-01T08:30:49Z" },
    ],
  };
  const solonPr = {
    prCreatedAt: "2026-12-31T09:01:15Z",
    headRef: "worktree-south-ossetia-done",
    runStartedAt: SOLON.runStartedAt,
    runBranches: { own: runBranches({ id: RUN }), reported: true },
    namedInHandoff: true,
  };

  await check(
    "the incident: a run that pushed to an existing pull request has it as result",
    () => {
      const handoffCommit = runHandoffCommit({ summary: { commit: "eb21616" } });
      assert(handoffCommit === "eb21616", String(handoffCommit));
      const carriesRunWork = prCarriesRunWork({ ...SOLON, onRunBranch: false, handoffCommit });
      assert(carriesRunWork, "the run's commit is on it");
      const got = prOwnership({ ...solonPr, carriesRunWork });
      assert(got.runs, "shown as the run's");
      assert(!got.mayAct, "Loki did not open it, so Loki does not merge or redraft it");
    },
  );

  await check("naming an older pull request without a commit of the run proves nothing", () => {
    const no = (over: object) =>
      assert(
        !prCarriesRunWork({ ...SOLON, onRunBranch: false, handoffCommit: null, ...over }),
        JSON.stringify(over),
      );
    no({}); // busy meanwhile, but nothing ties those commits to the run
    no({ handoffCommit: "abcdef1" }); // the run's commit is somewhere else
    no({ handoffCommit: "c247a19" }); // on it, but from before the run
    no({ onRunBranch: true, commits: SOLON.commits.slice(0, 1) }); // nothing new
    no({ onRunBranch: true, untilMs: Date.parse("2027-01-01T08:18:00Z") }); // a later run's
    no({ onRunBranch: true, commits: [] }); // unreadable
    assert(
      prCarriesRunWork({ ...SOLON, onRunBranch: true, handoffCommit: null }),
      "pushed to the run's own branch while it ran",
    );
    assert(!prOwnership(solonPr).runs, "commits not read: not claimed");
  });

  await check("a handoff's commit is a SHA or nothing", () => {
    for (const commit of ["none", "", "no commit", undefined])
      assert(runHandoffCommit({ summary: { commit } }) === null, String(commit));
    assert(runHandoffCommit({ summary: null }) === null, "no summary");
    assert(runHandoffCommit({ summary: { commit: "`EB21616` (pushed)" } }) === "eb21616", "ticks");
  });

  await check("refreshFixShipping records the existing pull request, asking GitHub", async () => {
    const read = async (commit: string | null) => {
      const asked: string[] = [];
      const fix = await refreshWith(
        {
          runId: RUN,
          userId: "u",
          cached: null,
          summaryDone: "PR #794 (https://github.com/bitbaum/solon/pull/794) has main merged in",
          evidence: null,
          gitUrl: "https://github.com/bitbaum/solon",
          autoShip: null,
          deployBroken: false,
          runStartedAt: SOLON.runStartedAt,
          runBranches: solonPr.runBranches,
          runWork: { commit, untilMs: SOLON.untilMs },
          reportedPrUrl: null,
          liveUrl: null,
        },
        (url) => {
          asked.push(url);
          if (/\/pulls\/794$/.test(url))
            return {
              number: 794,
              title: "South Ossetia",
              html_url: "https://github.com/bitbaum/solon/pull/794",
              state: "open",
              merged: false,
              created_at: solonPr.prCreatedAt,
              commits: 13,
              head: { ref: solonPr.headRef, sha: SOLON.commits[2].sha },
              base: { ref: "main" },
            };
          if (/\/pulls\/794\/commits/.test(url))
            return SOLON.commits.map((c) => ({
              sha: c.sha,
              commit: { committer: { date: c.at } },
            }));
          return {};
        },
      );
      return { fix, asked };
    };
    const own = await read("eb21616");
    assert(own.fix.state === "pr_open" && !own.fix.foreignPr, JSON.stringify(own.fix));
    assert(own.fix.pr?.number === 794, "its number");
    const mentioned = await read(null);
    assert(mentioned.fix.foreignPr === true, JSON.stringify(mentioned.fix));
    assert(!mentioned.asked.some((u) => u.includes("/commits?")), "no extra question");
  });

  await check(
    "live evidence: a push to an older pull request on the run's branch is it",
    async () => {
      const branch = "loki/run-70d1a78d";
      github([{ number: 12, head: branch, created_at: "2026-11-11T09:00:00Z" }]);
      const pulls = globalThis.fetch;
      const push = (created_at: string) => {
        globalThis.fetch = (async (input: RequestInfo | URL) =>
          String(input).includes("/events")
            ? new Response(
                JSON.stringify([
                  { type: "PushEvent", created_at, payload: { ref: `refs/heads/${branch}` } },
                ]),
              )
            : pulls(input)) as typeof fetch;
        return findRepoWorkEvidence(GIT_URL, "t", Date.parse(STARTED), own, null);
      };
      const got = await push("2026-11-12T03:58:00Z");
      assert(got?.kind === "pr" && got.url.endsWith("/pull/12"), JSON.stringify(got));
      assert(normalizeRepoWorkEvidence(got)?.updated === true, "and says it was updated");
      assert((await push("2026-11-11T10:00:00Z")) === null, "pushed before the run: not its work");
    },
  );

  await check("every caller hands the ledger the run's commit and window", () => {
    for (const rel of [
      "src/lib/run-follow.ts",
      "src/lib/run-follow-notify.ts",
      "src/lib/finished-session-close.ts",
      "src/lib/feedback/attach-work.ts",
    ])
      assert(
        /runWork: \{ commit: runHandoffCommit\(run\), untilMs: runEvidenceUntilMs\(run\) \}/.test(
          read(rel),
        ),
        rel,
      );
  });

  await check(
    "the ledger's two callers pass the run's branches, and it acts only on mayAct",
    () => {
      for (const rel of ["src/lib/run-follow.ts", "src/lib/feedback/attach-work.ts"]) {
        assert(
          /runBranches: \{ own: runBranches\(run\), reported: runReportedBranches\(run\) \}/.test(
            read(rel),
          ),
          `${rel} does not pass them`,
        );
      }
      assert(
        /runBranches: \{ own: runBranches\(run\), reported: runReportedBranches\(run\) \}/.test(
          read("src/lib/run-follow-notify.ts"),
        ),
        "run-follow-notify does not pass them",
      );
      const src = read("src/lib/feedback/fix-shipping-refresh.ts");
      // The pull request the runner itself reported closing the run on counts
      // like one the handoff names (for a runner that reports no branches).
      assert(
        /parsePrRef\(input\.reportedPrUrl, input\.gitUrl\)\?\.number === pr\.number/.test(src),
        "the runner's reported pull request is not recognised",
      );
      assert(/fromOurDispatch: owner\.mayAct,/.test(src), "auto-ship decides by time");
      assert(/pr\.nodeId &&\s*owner\.mayAct/.test(src), "keepDraft decides by time");
      assert(/else if \(!owner\.runs\) \{/.test(src), "display decides by time");
    },
  );

  // ── the evidence finder ─────────────────────────────────────────────────
  await check("the run's own pull request is found however many others are newer", async () => {
    const pulls: Pull[] = Array.from({ length: 14 }, (_, i) => ({
      number: 1700 + i,
      head: `person/branch-${i}`,
      created_at: `2026-11-12T04:${String(10 + i).padStart(2, "0")}:00Z`,
    }));
    pulls.push({ number: 1650, head: "loki/run-70d1a78d", created_at: "2026-11-12T03:55:00Z" });
    const log: string[] = [];
    github(pulls, log);
    const got = await findRepoWorkEvidence(GIT_URL, "t", Date.parse(STARTED), own);
    assert(got?.url.endsWith("/pull/1650") === true, `got ${got?.url}`);
    assert(got?.branch === "loki/run-70d1a78d", "the branch is not recorded");
    assert(
      log.every((u) => !u.includes("/pulls?") || u.includes("head=")),
      "asked without head",
    );
  });

  await check(
    "a finished run does not claim a pull request opened long after it ended",
    async () => {
      // Run A finished at 04:00 with nothing on GitHub; the next run of the
      // same session worked on A's branch and opened #1660 at 05:00.
      github([{ number: 1660, head: "loki/run-70d1a78d", created_at: "2026-11-12T05:00:00Z" }]);
      const until = runEvidenceUntilMs({ finishedAt: "2026-11-12T04:00:00Z" });
      assert(
        until === Date.parse("2026-11-12T04:00:00Z") + RUN_EVIDENCE_AFTER_FINISH_MS,
        `${until}`,
      );
      const got = await findRepoWorkEvidence(GIT_URL, "t", Date.parse(STARTED), own, until);
      assert(got === null, `claimed ${got?.url}`);
      const open = await findRepoWorkEvidence(GIT_URL, "t", Date.parse(STARTED), own, null);
      assert(open?.url.endsWith("/pull/1660") === true, "an open run lost its own pull request");
    },
  );

  await check("a pull request pushed just after the handoff still counts", async () => {
    github([{ number: 1661, head: "loki/run-70d1a78d", created_at: "2026-11-12T04:05:00Z" }]);
    const until = runEvidenceUntilMs({ finishedAt: new Date("2026-11-12T04:00:00Z") });
    const got = await findRepoWorkEvidence(GIT_URL, "t", Date.parse(STARTED), own, until);
    assert(got?.url.endsWith("/pull/1661") === true, `got ${got?.url}`);
  });

  // ── branch names and old evidence ───────────────────────────────────────
  await check("legal branch names are kept, illegal ones are not", () => {
    for (const ok of ["feature/#412-header", "fix+a", "user@host/x", "release/1.2.3", "a_b-c"])
      assert(cleanBranchName(ok) === ok, `${ok} dropped`);
    for (const bad of [
      "a b",
      "a..b",
      "a@{1}",
      "-x",
      "x.",
      "x.lock",
      "a/.b",
      "a//b",
      "x~1",
      "x^",
      "x:y",
      "HEAD",
      "@",
    ])
      assert(cleanBranchName(bad) === null, `${bad} kept`);
  });

  await check("whether a runner reported branches at all is known", () => {
    assert(!runReportedBranches({ payload: {} }), "no branches");
    assert(runReportedBranches({ payload: { branches: ["fix/x"] } }), "one branch");
  });

  await check("evidence keeps its branch, and old evidence is recognised as old", () => {
    const withBranch = normalizeRepoWorkEvidence({
      kind: "pr",
      url: `${GIT_URL}/pull/1650`,
      title: "x",
      atMs: 1,
      branch: "loki/run-70d1a78d",
    });
    assert(withBranch?.branch === "loki/run-70d1a78d", "branch dropped");
    const old = normalizeRepoWorkEvidence({
      kind: "pr",
      url: `${GIT_URL}/pull/1636`,
      title: "x",
      atMs: 1,
    });
    assert(old !== null && old.branch === undefined, "old evidence misread");
  });

  await check("an old pull request's head branch can be read back from GitHub", async () => {
    github([{ number: 1636, head: "ops/grubenv-repair", created_at: "2026-11-12T03:58:00Z" }]);
    assert((await fetchPrHeadRef(`${GIT_URL}/pull/1636`, "t")) === "ops/grubenv-repair", "head");
    assert((await fetchPrHeadRef(`${GIT_URL}/pull/9`, "t")) === undefined, "unknown is not null");
  });

  await check("old evidence is checked before it is trusted, and removed when foreign", () => {
    const src = read("src/lib/run-evidence-live.ts");
    assert(
      /if \(known\?\.branch\) return refBelongsToRun\(known\.branch, own\) \? known : null;/.test(
        src,
      ),
      "recorded branch not checked",
    );
    assert(
      /const head = await fetchPrHeadRef\(known\.url, token\);/.test(src),
      "old evidence not checked",
    );
    assert(/await replaceRunEvidence\(run\.id, userId, null\)/.test(src), "foreign evidence kept");
    const track = read("src/lib/run-track-load.ts");
    assert(
      /evidence = await findLiveRunEvidence\(userId, run, gitUrl, now\);/.test(track),
      "track",
    );
    assert(
      /if \(evidence && !evidence\.branch && !ownerView\) \{/.test(track),
      "other views trust old evidence",
    );
  });

  // ── the runner's own "shipped" close ───────────────────────────────────
  // A session carrying on from an earlier run sits on that run's branch; the
  // runner took that branch's pull request as the new run's, closed the run
  // Done with it, and stopped the shared session.
  await check(
    "the runner closes a run as shipped only with a pull request opened during it",
    () => {
      const began = Date.parse("2026-11-12T03:50:00Z");
      assert(!openedDuringRun("2026-11-12T03:10:00Z", began), "an earlier run's pull request");
      assert(openedDuringRun("2026-11-12T03:55:00Z", began), "the run's own");
      assert(openedDuringRun("2026-11-12T03:49:30Z", began), "a little clock difference");
      assert(!openedDuringRun(undefined, began), "unknown counts as earlier");
      const src = read("desktop/src/main/run-progress.ts");
      assert(
        /findShippedPr\(t\.tab, t\.dir, t\.startedAt\)/.test(src),
        "the run's start is not passed",
      );
    },
  );

  await check("the runner stops the agent only when the server closed this run", () => {
    const src = read("desktop/src/main/run-progress.ts");
    assert(
      /if \(answer\?\.closed === true\) \{\s*await terminatePty/.test(src),
      "the session is stopped whatever the server answered",
    );
    const route = read("src/app/api/control/runs/[id]/progress/route.ts");
    assert(/closed: closed !== null/.test(route), "the server does not say it closed the run");
  });

  if (failures) {
    console.log(`\nrun-evidence-ownership: ${failures} failed`);
    process.exit(1);
  }
  console.log("\nrun-evidence-ownership: all passed");
}

void main();
