/**
 * What is working now: one definition, and the pages that say it agree.
 * Run: npx tsx scripts/test/work-now.ts
 */
import assert from "node:assert/strict";
import { computePageNow } from "../../src/lib/compute/page-now";
import { pictureOf } from "../../src/lib/awareness/picture";
import { projectOfFolder } from "../../src/lib/agents/session-census";
import { machineStatusOf, type Status } from "../../src/lib/status/model";
import { openRunsOf, type OpenRunRow } from "../../src/lib/status/open-runs";
import { workLine } from "../../src/lib/status/work-line";
import { workNow } from "../../src/lib/status/work-now";
import type { ReportedSession } from "../../src/lib/agents/session-census";

const now = new Date("2026-12-24T03:20:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

type Panes = Parameters<typeof machineStatusOf>[0]["panes"];
const cloud = (panes: Panes, sessions: ReportedSession[] = []) =>
  machineStatusOf(
    {
      channel: "cloud",
      observedAt: ago(0.2),
      runnerVersion: null,
      machine: { hostname: "box", sessions: { readAt: now.getTime(), sessions } },
      powerSource: null,
      panes,
      aiTools: null,
    },
    { connected: true, now, aiToolNames: { claude: "Claude Code", codex: "Codex" } },
  );
const run = (id: string, payload: Record<string, unknown>, startedMinutesAgo = 60): OpenRunRow => ({
  id,
  projectKey: "loki",
  adapter: "claude",
  startedAt: ago(startedMinutesAgo),
  finishedAt: null,
  payload: { projectKey: "loki", projectPath: "", ...payload } as OpenRunRow["payload"],
});
const onCloud = { ranOn: { channel: "cloud", hostname: "box" } };
const status = (panes: Panes, runs: OpenRunRow[] = [], more: Partial<Status> = {}): Status => ({
  machines: [cloud(panes)],
  readAt: now.toISOString(),
  openRuns: openRunsOf(runs, now.getTime()),
  ...more,
});
const idlePane = { tab: "loki", agentCli: "claude", lastOutputAt: ago(45).toISOString() };
const busyPane = { tab: "loki", agentCli: "claude", lastOutputAt: ago(1).toISOString() };

// A pane is called by the first words of its request: the name is enough, and
// the project is not said twice.
assert.equal(
  workNow(
    status([
      {
        ...busyPane,
        tab: "tlonix~1a2b3c4d",
        label: "Tlonix site translations (queued item DT-3). Repo bitbaum/tlonix, site source in",
      },
    ]),
  ).working[0]?.title,
  "Site translations",
);

// The live disagreement: a run left open on a session that sits idle. One page
// said "Working now: Loki", another "Nothing is running anywhere".
for (const quiet of [
  { ...onCloud, lastProgressAt: ago(40).toISOString() },
  { ...onCloud, deliveredAt: ago(25).toISOString() },
]) {
  const s = status([idlePane], [run("r1", quiet, 26)]);
  const work = workNow(s);
  assert.equal(work.working.length, 0);
  assert.equal(work.silent.length, 1, "it went quiet, and is said once");
  assert.equal(work.idle.length, 0, "a session and its run are one piece of work");
  assert.equal(workLine(s).sentence, "Nothing is running right now.");
  const compute = computePageNow({ work, ciJobs: [], ciRead: true, capacity: null });
  assert.equal(compute.running, false);
  assert.equal(pictureOf({ now, projects: [], work, tools: [] }).runningAnywhere, false);
}

// Working, by the session or by its run: once, and the same words everywhere.
for (const s of [
  status([busyPane], [run("r1", { ...onCloud, lastProgressAt: ago(1).toISOString() })]),
  status([idlePane], [run("r1", { ...onCloud, lastProgressAt: ago(1).toISOString() })]),
  status([], [run("r1", { ...onCloud, lastProgressAt: ago(1).toISOString() })]),
]) {
  const work = workNow(s);
  assert.equal(work.working.length, 1);
  const [entry] = work.working;
  assert.equal(entry!.project, "Loki");
  assert.equal(entry!.aiTool, "Claude Code");
  assert.equal(entry!.machine, "Loki Cloud");
  assert.equal(entry!.tab, "loki");
  assert.equal(entry!.since, ago(60).toISOString());
  assert.equal(entry!.href, "/terminal?source=cloud&tab=loki");
  const words = "Working now: Loki on Claude Code, Loki Cloud.";
  assert.equal(workLine(s).sentence, words);
  assert.equal(
    computePageNow({ work, ciJobs: [], ciRead: true, capacity: null }).runningLine,
    words,
  );
  assert.equal(pictureOf({ now, projects: [], work, tools: [] }).idleLine, words);
}

// The same tab on another machine is other work.
{
  const other = { ranOn: { channel: "local", hostname: "laptop" } };
  const s = status([busyPane], [run("r1", { ...other, lastProgressAt: ago(1).toISOString() })]);
  assert.equal(workNow(s).working.length, 2);
}

// Waiting, queued, a tool that ended, and a person's own terminal.
{
  const s = status(
    [
      { tab: "heidi", agentCli: "claude", waiting: "permission" },
      { tab: "loki-home", agentCli: "claude", lastOutputAt: ago(1).toISOString() },
      { tab: "evig", agentCli: "codex" },
    ],
    [
      run("sent", { sessionTab: "loki~aaaa1111" }, 2),
      run("ended", { sessionTab: "loki~bbbb2222", blocked: "exited" }),
      run("signin", { sessionTab: "loki~cccc3333", blocked: "auth" }),
      run("held", { sessionTab: "loki~dddd4444" }, 2),
    ],
    {
      queued: [
        {
          id: "c1",
          tab: "loki~dddd4444",
          channel: "cloud",
          title: "Dark mode",
          aiTool: "Codex",
          model: null,
          machine: "Loki Cloud",
          runId: "held",
          askedAt: ago(2).toISOString(),
          line: "Waiting for a place.",
        },
      ],
    },
  );
  const work = workNow(s);
  assert.equal(work.working.length, 0, "a person's own terminal is not work");
  assert.deepEqual(work.waiting.map((e) => e.line).sort(), [
    "Needs you: approval",
    "Needs you: sign in",
  ]);
  assert.deepEqual(work.queued.map((e) => e.line).sort(), ["Starting", "Waiting for a place"]);
  assert.deepEqual(work.silent.map((e) => e.line).sort(), [
    "Not reporting what it does",
    "Stopped: its AI tool ended",
  ]);
}

// Started outside Loki: named by its project, never by a folder or an id, and
// it has no screen here.
{
  const outside = (cwd: string, id: string): ReportedSession => ({
    tool: "claude",
    id,
    name: null,
    cwd,
    worktree: null,
    state: "working",
    startedAt: ago(5).getTime(),
    pid: 1,
    from: "cli",
  });
  const s: Status = {
    readAt: now.toISOString(),
    machines: [
      cloud(
        [],
        [
          outside("/home/x/dev/heidi/.claude/worktrees/a", "5a7e9040-a961-4c75-9abc-1234567890ab"),
          outside("/tmp", "pid:77"),
        ],
      ),
    ],
  };
  const { working } = workNow(s);
  assert.deepEqual(working.map((e) => e.project).sort(), ["A session outside Loki", "Heidi"]);
  for (const e of working) {
    assert.equal(e.title, null);
    assert.equal(e.tab, null);
    assert.equal(e.href, "/terminal");
    assert.equal(e.aiTool, "Claude Code");
  }
  assert.doesNotMatch(JSON.stringify(workLine(s).text), /tmp|pid|5a7e9040/i);
}
assert.equal(projectOfFolder("/home/x"), null);
assert.equal(projectOfFolder("/tmp/build"), null);
assert.equal(projectOfFolder("/srv/apps/loki/"), "loki");

// No machine reports: said as that, never as "nothing is running".
assert.match(
  workLine({ machines: [], readAt: now.toISOString() }).sentence,
  /^No computer is (on|connected yet)\./,
);

console.log("work-now: ok");
