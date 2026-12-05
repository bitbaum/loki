/**
 * The top of Control (components/control/control-now): one card per job being
 * built, with what it is and what it is doing now, each opening the live
 * session; and what got done. Before, the page said "Building · 1 agent
 * working" and nothing on it could be tapped (2026-10-17).
 *
 * Run: npx tsx scripts/test/control-now.ts
 */
import assert from "node:assert/strict";
import {
  buildDoneJobs,
  buildNowJobs,
  elapsedLabel,
  sessionHref,
  waitingLine,
} from "@/components/control/control-now";
import { humanStep } from "@/lib/execution-status";
import type { ProjectOperationsSnapshot } from "@/components/control/control-presenter";
import type { ProjectState } from "@/lib/control-types";

const NOW = Date.parse("2026-10-17T18:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

type Run = NonNullable<ProjectState["latestOrchestrationRun"]>;
function run(over: Partial<Run>): Run {
  return {
    id: "run-1",
    adapter: "claude",
    intent: "custom",
    state: "running",
    startedAt: ago(12),
    finishedAt: null,
    summary: null,
    tokensIn: null,
    tokensOut: null,
    tokensCacheRead: null,
    costUsd: null,
    payload: null,
    ...over,
  };
}
function snap(
  tab: string,
  phase: ProjectOperationsSnapshot["phase"],
  over: Partial<ProjectState> = {},
): ProjectOperationsSnapshot {
  const project = {
    tab,
    liveTab: tab,
    session: null,
    profile: null,
    currentPrompt: null,
    liveAgentTurns: null,
    latestOrchestrationRun: null,
    ...over,
  } as unknown as ProjectState;
  return { project, phase } as unknown as ProjectOperationsSnapshot;
}

let n = 0;
const ok = (cond: boolean, label: string) => {
  assert.ok(cond, label);
  n++;
};

// A working project with a live step.
const working = snap("center-com-3", "working", {
  latestOrchestrationRun: run({
    title: "Develop a new version of this existing website: center-com.ru",
    lastProgressAt: ago(1),
    lastStep: { text: "Editing Header.tsx", at: ago(1) },
  }),
});
const [job] = buildNowJobs([working], NOW);
ok(
  job?.title === "Develop a new version of this existing website: center-com.ru",
  "the job is named in words",
);
ok(job?.status === "Editing Header.tsx", "and says what it is doing now");
ok(job?.tone === "working", "working");
ok(
  job?.href === "/terminal?project=center-com-3&view=chat&run=run-1",
  "the card opens the live conversation for this run",
);
ok(elapsedLabel(job!.since, NOW) === "12m", "how long it has been at it");

// A stale step is not presented as current.
const stale = snap("a", "working", {
  latestOrchestrationRun: run({
    lastProgressAt: ago(30),
    lastStep: { text: "Editing x", at: ago(30) },
  }),
});
ok(
  buildNowJobs([stale], NOW)[0]?.status === "Working on it",
  "a step from 30 minutes ago is not 'now'",
);

// 2026-12-04: "Being built" showed a bash loop. A raw tool call is never a status.
for (const raw of [
  "for i in $(seq 1 50); do sleep 10; done",
  "pnpm run verify 2>&1 | tail -40",
  "cat /home/ubuntu/dev/loki/src/app/page.tsx",
  "Bash: git status --short",
  "5s hung or idle",
  "src/lib/notify/policy.ts",
]) {
  const raw1 = snap("raw", "working", {
    latestOrchestrationRun: run({ lastProgressAt: ago(1), lastStep: { text: raw, at: ago(1) } }),
  });
  ok(
    buildNowJobs([raw1], NOW)[0]?.status === "Working on it",
    `"${raw.slice(0, 24)}…" is not shown`,
  );
  const noProgress = snap("raw2", "working", {
    latestOrchestrationRun: run({ lastStep: { text: raw, at: ago(1) } }),
  });
  const st = buildNowJobs([noProgress], NOW)[0]?.status ?? "Starting";
  ok(!/seq|sleep|pnpm|\/home|git |hung|policy\.ts/.test(st), `nor on a row still starting: ${st}`);
}
ok(humanStep("Editing Header.tsx") === "Editing Header.tsx", "a sentence stays");
ok(
  humanStep("Checking the page in a browser") === "Checking the page in a browser",
  "so does a plain step",
);

// Waiting on you leads, and says so.
const asking = snap("heidi", "awaiting_you", {
  session: { blockReason: "Which logo should I use?" } as ProjectState["session"],
});
const signin = snap("solon", "working", {
  latestOrchestrationRun: run({ id: "r2", blocked: "auth" }),
});
const order = buildNowJobs([working, asking, signin], NOW);
ok(order[0]?.tone === "you" && order[1]?.tone === "you", "what needs you comes first");
const asked = order.find((j) => j.tab === "heidi");
// Owner, 2026-11-12: the row read "Waiting for you · Waiting for your answer"
// and never said what answer was needed.
ok(asked?.status === "Needs you", "the state is the canonical word, once");
ok(asked?.question === "Which logo should I use?", "then the question itself");
ok(asked?.reply === true, "and it can be answered from the row");
ok(
  order.find((j) => j.tab === "solon")?.question === "Someone has to sign the agent in" &&
    order.find((j) => j.tab === "solon")?.reply === false,
  "a sign-in wait is named, and is not answered by typing",
);
ok(
  order.every((j) => j.tone !== "you" || j.status === "Needs you"),
  "no surface word but the canonical one on a row that needs you",
);

// No block reason: the agent's own next step, then the run's.
const nextOnly = snap("evig", "awaiting_you", {
  session: { next: "Tell me which domain to use\n  for the shop" } as ProjectState["session"],
});
ok(
  buildNowJobs([nextOnly], NOW)[0]?.question === "Tell me which domain to use for the shop",
  "the session's next, in one line",
);
const runNext = snap("kivvi", "awaiting_you", {
  latestOrchestrationRun: run({
    finishedAt: ago(2),
    summary: { next: "Confirm the price list" } as Run["summary"],
  }),
});
ok(
  buildNowJobs([runNext], NOW)[0]?.question === "Confirm the price list",
  "else the run's handoff next",
);
const bare = snap("solon2", "awaiting_you");
ok(
  (buildNowJobs([bare], NOW)[0]?.question ?? "").length > 0,
  "never a bare 'Needs you' with nothing after it",
);

// A permission prompt shows what it asks; it is answered in the session.
const perm = snap("printcraft", "working", {
  latestOrchestrationRun: run({
    id: "r3",
    blocked: "permission",
    blockedQuestion: "Run  pnpm install?",
  }),
});
const permJob = buildNowJobs([perm], NOW)[0];
ok(permJob?.question === "It asks: Run pnpm install?", "the permission it asks for");
ok(permJob?.reply === false, "a keypress in a dialog is not a typed reply");

// A waiting row shows the question, not "Waiting for you" twice (2026-11-12).
// The "Needs you" row shows what is needed — the question — once; the
// section heading already says it needs you.
ok(
  waitingLine({
    title: "Fix the footer",
    status: "Needs you",
    question: "Which logo should I use?",
  }) === "Which logo should I use?",
  "a waiting row shows the question",
);
ok(
  waitingLine({ title: "Fix the footer", status: "Needs you", question: null }) ===
    "Fix the footer",
  "without a question, the task",
);

// A run sent long ago that never reported a step: not started, said plainly.
const unstarted = snap("u", "not_running", {
  latestOrchestrationRun: run({ startedAt: new Date(NOW - 2 * 3600_000).toISOString() }),
});
const unstartedJob = buildNowJobs([unstarted], NOW)[0];
ok(unstartedJob?.tone === "quiet", "an unstarted run is quiet");
ok(
  unstartedJob?.status === "Not started yet — sent 2h ago",
  `an unstarted run says when it was sent, not 'runner' (${unstartedJob?.status})`,
);

// Idle projects are not jobs.
ok(buildNowJobs([snap("idle", "not_running")], NOW).length === 0, "idle is not a job");

// A run that stopped reporting.
const quiet = snap("q", "not_running", {
  latestOrchestrationRun: run({ lastProgressAt: ago(40) }),
});
ok(buildNowJobs([quiet], NOW)[0]?.tone === "quiet", "an open run that went quiet says so");
ok(
  /^No word from it for \d+m$/.test(buildNowJobs([quiet], NOW)[0]?.status ?? ""),
  "and says for how long, not 'No update for a while'",
);

// A parallel run opens its own tab.
ok(
  sessionHref(working.project, run({ sessionTab: "center-com-3~abcd1234" })).startsWith(
    "/terminal?project=center-com-3%7Eabcd1234",
  ),
  "a parallel run opens its own session",
);

// Done.
const shipped = snap("loki", "completed", {
  profile: { url: "https://loki.orangecat.ch" } as ProjectState["profile"],
  latestOrchestrationRun: run({
    id: "r3",
    title: "Make the save button bigger",
    finishedAt: ago(30),
    outcome: "success",
    payload: { fix: { state: "deployed", prNumber: 12, prUrl: "https://github.com/x/y/pull/12" } },
  }),
});
const failed = snap("evig", "not_running", {
  latestOrchestrationRun: run({ id: "r4", finishedAt: ago(90), outcome: "error" }),
});
const old = snap("old", "not_running", {
  latestOrchestrationRun: run({ id: "r5", finishedAt: ago(60 * 30), outcome: "success" }),
});
const done = buildDoneJobs([failed, shipped, old], NOW);
ok(done.length === 2, "only the last day");
ok(done[0]?.title === "Make the save button bigger", "newest first");
ok(done[0]?.result === "#12 merged and deployed" && done[0]?.tone === "good", "what came of it");
ok(done[0]?.links[0]?.label === "Open the site", "the site to look at, first");
ok(
  done[0]?.links.some((l) => l.label === "See the change"),
  "and the change",
);
ok(done[1]?.tone === "bad" && done[1]?.result === "Stopped with an error", "a failure says so");
ok(
  done[1]?.links.at(-1)?.href === "/terminal?project=evig&view=chat",
  "a finished run's session opens without pinning a closed run",
);

ok(elapsedLabel(NOW - 125 * 60_000, NOW) === "2h 5m", "hours");
ok(elapsedLabel(NOW - 26 * 3_600_000, NOW) === "1d", "days, compact like the rest of Home");
ok(elapsedLabel(NOW - 20_000, NOW) === "just now", "seconds");

console.log(`✓ control-now: ${n} checks passed`);
