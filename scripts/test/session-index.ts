/**
 * The session index and what steers by it (DLE-11): one list of sessions
 * across machines, one meaning of "live", lanes that resume in place, a model
 * chosen at spawn, and a full builder that parks an idle session instead of
 * asking a person to close one.
 */
import assert from "node:assert/strict";
import {
  buildSessionIndex,
  fillMissingFolders,
  filterSessionIndex,
  longestIdleSession,
  openSessionOf,
  type IndexSnapshot,
  pageSessionIndex,
  workingSessionCount,
  type IndexRun,
} from "../../src/lib/session-index";
import { resumeAfterStopPrompt } from "../../src/lib/agent-execution/box-watch";
import { planLaneSteer, SESSION_WAITING_CODE } from "../../src/lib/session-steer";
import { chooseSessionModel, claudeModelsOf, sessionTitleFor } from "../../src/lib/session-model";
import {
  agentLimitRefusal,
  sessionToPark,
  PARK_MIN_IDLE_MS,
} from "../../src/lib/agent-session-limit";
import { classifyExecutionFailure } from "../../src/lib/execution-status";
import { sanitizePaneSessionFacts } from "../../src/db/schema/runtime-snapshots";
import { heldReasons } from "../../src/lib/queue-wait";
import { newlyAskingTabs } from "../../src/lib/session-waiting-events";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const now = Date.parse("2026-12-05T18:00:00Z");
const fresh = new Date(now - 5_000);
const run = (over: Partial<IndexRun>): IndexRun => ({
  id: "8ff7d94e-0000-4000-8000-000000000001",
  projectKey: "Heidi",
  adapter: "claude",
  startedAt: new Date(now - 3_600_000),
  finishedAt: null,
  outcome: null,
  sessionTab: null,
  channel: null,
  model: null,
  title: null,
  error: null,
  delivered: true,
  folder: null,
  lastProgressAt: null,
  ...over,
});

const lane = run({
  sessionTab: "Heidi~8ff7d94e",
  title: "drills, articles & verb forms",
  model: "fable",
});
const endedLane = run({
  id: "b1d5bd70-0000-4000-8000-000000000002",
  sessionTab: "Heidi~b1d5bd70",
  finishedAt: new Date(now - 18 * 60_000),
  outcome: "success",
  title: "fix the login page",
});
const oldLane = run({
  id: "aaaaaaaa-0000-4000-8000-000000000003",
  sessionTab: "Heidi~aaaaaaaa",
  startedAt: new Date(now - 40 * 86_400_000),
  finishedAt: new Date(now - 40 * 86_400_000),
  outcome: "success",
});

const rows = buildSessionIndex({
  now,
  snapshots: [
    {
      channel: "cloud",
      observedAt: fresh,
      openTabs: ["Heidi", "Heidi~8ff7d94e", "loki-shell-0a1b2c3d"],
      panes: [
        {
          tab: "Heidi~8ff7d94e",
          paneIndex: 0,
          agentCli: "claude",
          cwd: "/w/Heidi~8ff7d94e/x",
          model: "fable",
          label: "drills",
          waiting: "permission",
          lastOutputAt: new Date(now - 60_000).toISOString(),
          children: 3,
          heavyLockSince: new Date(now - 30_000).toISOString(),
        },
        { tab: "Heidi", paneIndex: 0, agentCli: "claude", cwd: "/w/Heidi" },
      ],
    },
    // A stale heartbeat proves nothing: its tabs are not live.
    { channel: "local", observedAt: new Date(now - 3_600_000), openTabs: ["old"], panes: [] },
  ],
  runs: [lane, endedLane, oldLane],
  hookSessions: [
    {
      sessionId: "s-laptop",
      projectKey: "kivvi",
      cwd: "/Users/g/dev/kivvi",
      agent: "claude",
      startedAt: new Date(now - 600_000),
      endedAt: null,
      updatedAt: new Date(now - 10_000),
    },
    // The hook row of the live lane's own folder is that lane, not a second row.
    {
      sessionId: "s-lane",
      projectKey: "Heidi",
      cwd: "/w/Heidi~8ff7d94e/x",
      agent: "claude",
      startedAt: new Date(now - 600_000),
      endedAt: null,
      updatedAt: new Date(now - 10_000),
    },
  ],
});
const byId = (id: string) => rows.find((r) => r.id === id)!;

check("a session heard from after its machine's last list is open, not ended", () => {
  const listed = new Date(now - 4 * 60_000);
  const machine = { channel: "local", observedAt: listed, openTabs: [], panes: [] };
  const heard = (lastProgressAt: Date | null, finishedAt: Date | null = null) =>
    buildSessionIndex({
      snapshots: [machine],
      runs: [run({ sessionTab: "Heidi~8ff7d94e", channel: "local", lastProgressAt, finishedAt })],
      now,
    })[0]!.liveness;
  assert.equal(heard(new Date(now - 30_000)), "live_pty");
  assert.equal(heard(new Date(now - 5 * 60_000)), "ended_resumable", "listed since, without it");
  assert.equal(heard(null), "ended_resumable");
  assert.equal(heard(new Date(now - 30_000), new Date(now - 10_000)), "ended_resumable");
});

check("one row per session: live PTYs, ended lanes, hook sessions; never a shell", () => {
  assert.deepEqual(
    rows.map((r) => r.id).sort(),
    [
      "cloud:Heidi",
      "cloud:Heidi~8ff7d94e",
      "cloud:Heidi~aaaaaaaa",
      "cloud:Heidi~b1d5bd70",
      "hook:s-laptop",
      // Open when its computer was last heard from: listed, and said so.
      "local:old",
    ].sort(),
  );
  assert.equal(byId("local:old").liveness, "ended_resumable");
  assert.ok(byId("local:old").unreachableSince);
});

check("the project tab keeps the name given at launch, not an older run's title", () => {
  const [row] = buildSessionIndex({
    now,
    snapshots: [
      {
        channel: "cloud",
        observedAt: fresh,
        openTabs: ["Heidi"],
        panes: [{ tab: "Heidi", paneIndex: 0, agentCli: "claude", label: "Fix the footer" }],
      },
    ],
    runs: [run({ title: "Review Heidi: Design and usability" })],
  });
  assert.equal(row?.title, "Fix the footer");
});

check("a lane in a fresh heartbeat is live, with its title, model and liveness", () => {
  const r = byId("cloud:Heidi~8ff7d94e");
  assert.equal(r.liveness, "live_pty");
  assert.equal(r.projectKey, "Heidi");
  assert.equal(r.title, "drills, articles & verb forms");
  assert.equal(r.model, "fable");
  assert.equal(r.state, "waiting");
  assert.equal(r.waitingReason, "permission");
  assert.equal(r.children, 3);
  assert.ok(r.heavyLockSince && r.lastOutputAt);
});

check("an ended lane is resumable for two weeks, then just ended", () => {
  assert.equal(byId("cloud:Heidi~b1d5bd70").liveness, "ended_resumable");
  assert.equal(byId("cloud:Heidi~b1d5bd70").state, "done");
  assert.equal(byId("cloud:Heidi~aaaaaaaa").liveness, "ended");
});

check("a Cursor lane Loki stopped stays resumable, so Earlier still lists it", () => {
  const cursor = buildSessionIndex({
    now,
    snapshots: [
      {
        channel: "cloud",
        observedAt: fresh,
        openTabs: [],
        panes: [],
        stopped: [
          { tab: "loki~c0ffee12", why: "over-memory", at: new Date(now - 60_000).toISOString() },
        ],
      },
    ],
    runs: [
      run({
        id: "c0ffee12-0000-4000-8000-000000000099",
        projectKey: "loki",
        adapter: "cursor",
        sessionTab: "loki~c0ffee12",
        folder: "/home/ubuntu/.loki/worktrees/loki-c0ffee12",
        finishedAt: new Date(now - 30_000),
        outcome: "timeout",
      }),
    ],
  }).find((r) => r.tab === "loki~c0ffee12")!;
  assert.equal(cursor.liveness, "ended_resumable");
  assert.equal(cursor.stopped?.why, "over-memory");
  assert.equal(cursor.folder, "/home/ubuntu/.loki/worktrees/loki-c0ffee12");
});

check("what asks the person comes first; filters and pages have no cap", () => {
  assert.equal(rows[0]!.id, "cloud:Heidi~8ff7d94e");
  assert.equal(filterSessionIndex(rows, { live: true }).length, 2);
  assert.equal(
    filterSessionIndex(rows, { machine: "local" }).length,
    2,
    "one of them on the computer that went quiet",
  );
  assert.equal(filterSessionIndex(rows, { project: "heidi" }).length, 4);
  const many = Array.from({ length: 130 }, (_, i) => ({ ...rows[0]!, id: `cloud:t${i}` }));
  const first = pageSessionIndex(many, null);
  assert.equal(first.sessions.length, 50);
  assert.equal(first.total, 130);
  const last = pageSessionIndex(many, "100");
  assert.equal(last.sessions.length, 30);
  assert.equal(last.nextCursor, null);
});

check("the cap counts sessions at work; the longest-idle one is the one to park", () => {
  assert.equal(workingSessionCount(rows, "cloud"), 1);
  assert.equal(longestIdleSession(rows, "cloud")?.id, "cloud:Heidi");
});

check(
  "a lane tab: deliver when live, refuse while asking, resume when ended, else session-ended",
  () => {
    const live = byId("cloud:Heidi~8ff7d94e");
    const asking = planLaneSteer({ tab: live.tab!, session: live });
    assert.equal(asking.kind, "refuse");
    assert.equal(asking.kind === "refuse" && asking.body.code, SESSION_WAITING_CODE);
    assert.deepEqual(
      planLaneSteer({
        tab: live.tab!,
        session: { ...live, state: "working", waitingReason: null },
      }),
      { kind: "deliver", midTurn: true },
    );
    // Waiting on its own CI is working, not a question: deliver.
    assert.equal(
      planLaneSteer({ tab: live.tab!, session: { ...live, state: "working", waitingReason: "ci" } })
        .kind,
      "deliver",
    );
    const ended = byId("cloud:Heidi~b1d5bd70");
    assert.deepEqual(planLaneSteer({ tab: ended.tab!, session: ended }), {
      kind: "resume",
      resumeOf: endedLane.id,
      project: "Heidi",
      provider: "claude",
      machine: "cloud",
    });
    const gone = planLaneSteer({ tab: "Heidi~aaaaaaaa", session: byId("cloud:Heidi~aaaaaaaa") });
    assert.equal(gone.kind === "refuse" && gone.body.code, "session-ended");
    assert.equal(planLaneSteer({ tab: "Heidi~cccccccc", session: null }).kind, "refuse");
    assert.equal(planLaneSteer({ tab: "Heidi", session: null }).kind, "not-a-lane");
    // Opened in the terminal: no run, but its folder is there to go back to.
    const opened = { ...ended, runId: null, folder: "/w/heidi-b1d5bd70/b1d5bd70" };
    assert.equal(
      planLaneSteer({ tab: ended.tab!, session: opened, wantsResume: true }).kind,
      "resume",
    );
  },
);

check("the model is chosen at spawn: asked, then the project's, then the newest Opus", () => {
  const cli = ["sonnet", "opus", "fable"];
  assert.deepEqual(
    chooseSessionModel({ adapter: "claude", asked: "sonnet", isOwner: true, cliModels: cli }),
    { model: "sonnet", source: "asked" },
  );
  assert.equal(
    chooseSessionModel({ adapter: "claude", projectPref: "opus", isOwner: true, cliModels: cli })
      .source,
    "project",
  );
  const owner = chooseSessionModel({ adapter: "claude", isOwner: true, cliModels: cli });
  assert.equal(owner.source, "owner-default");
  assert.equal(owner.model, "opus", "the newest Opus, though the CLI offers another family too");
  assert.equal(
    chooseSessionModel({ adapter: "claude", isOwner: true, cliModels: ["sonnet", "haiku"] }).model,
    "sonnet",
    "a CLI without Opus gives the best it has",
  );
  assert.deepEqual(chooseSessionModel({ adapter: "claude", isOwner: false, cliModels: cli }), {
    model: undefined,
    source: "cli-default",
  });
  // Something that is not a model name never reaches a shell.
  assert.equal(
    chooseSessionModel({ adapter: "claude", asked: "opus; rm -rf /", isOwner: false }).model,
    undefined,
  );
  // The project's model was saved while it ran on another tool: that tool's
  // name is neither started nor shown (R34).
  const pref = (adapter: string, projectPref: string, cliModels?: string[]) =>
    chooseSessionModel({ adapter, projectPref, isOwner: true, cliModels }).model;
  for (const tool of ["codex", "gemini", "cursor", "grok"])
    assert.equal(pref(tool, "opus"), undefined);
  assert.equal(pref("codex", "claude-opus-5-6"), undefined);
  assert.equal(pref("grok", "gpt-6.2-sol"), undefined);
  assert.equal(pref("codex", "gpt-6.2-sol"), "gpt-6.2-sol");
  assert.equal(pref("codex", "own-model", ["own-model"]), "own-model", "its own list decides");
  assert.deepEqual(
    claudeModelsOf(
      [
        { channel: "local", providerInventory: [{ id: "claude", models: ["sonnet"] }] },
        { channel: "cloud", providerInventory: [{ id: "claude", models: cli }] },
      ],
      "cloud",
    ),
    cli,
  );
});

check("a session is called by its title or its request, never its tab id", () => {
  assert.equal(
    sessionTitleFor({ title: "Heidi · drills, articles & verb forms" }),
    "Heidi · drills, articles & verb forms",
  );
  assert.equal(
    sessionTitleFor({
      request: "NOTE: you are in a worktree\n\nFix the login page spacing.\nMore.",
    }),
    "Fix the login page spacing.",
  );
  const long = 'Every substrata PR is red on one test: "no committed dataset in the fixture"';
  assert.equal(sessionTitleFor({ request: long }), long);
  assert.equal(sessionTitleFor({}), undefined);
  // Resumed: Loki's own words never become the name.
  const resume = resumeAfterStopPrompt("over-memory", "/home/u/loki");
  assert.equal(sessionTitleFor({ request: resume }), undefined);
  assert.equal(
    sessionTitleFor({ title: "Fix the login page", request: resume }),
    "Fix the login page",
  );
});

check("a full builder parks its longest-idle session; nobody is asked to close one", () => {
  const open = ["a", "b", "c", "d", "e"];
  const refusal = agentLimitRefusal({ channel: "cloud", tab: "f", openTabs: open, max: 5 });
  assert.ok(refusal);
  assert.doesNotMatch(refusal!, /close one/i);
  assert.equal(classifyExecutionFailure(refusal), "builder-full");
  const t = 1_000_000_000;
  assert.equal(
    sessionToPark({
      now: t,
      sessions: [
        { tab: "a", lastActivityAt: t - 10_000 }, // at work
        { tab: "b", lastActivityAt: t - 9 * 60_000, waiting: true }, // asking: keep
        { tab: "c", lastActivityAt: t - 8 * 60_000, busy: true }, // heavy step: keep
        { tab: "d", lastActivityAt: t - 7 * 60_000 },
        { tab: "e", lastActivityAt: t - 5 * 60_000 },
        { tab: "loki-shell-0a1b2c3d", lastActivityAt: t - 60 * 60_000 },
      ],
    }),
    "d",
  );
  assert.equal(
    sessionToPark({ now: t, sessions: [{ tab: "a", lastActivityAt: t - PARK_MIN_IDLE_MS + 1 }] }),
    null,
    "every session at work: none is parked, the new work is held in the queue",
  );
});

check("the heartbeat's session facts are validated on the way in", () => {
  assert.deepEqual(
    sanitizePaneSessionFacts({
      model: "fable",
      label: "  drills  ",
      waiting: "permission",
      children: 2.9,
      lastOutputAt: "2026-12-05T18:00:00Z",
      heavyLockSince: "nonsense",
      sessionId: "abc-123",
    }),
    {
      model: "fable",
      label: "drills",
      waiting: "permission",
      children: 2,
      lastOutputAt: "2026-12-05T18:00:00.000Z",
      sessionId: "abc-123",
    },
  );
  assert.deepEqual(
    sanitizePaneSessionFacts({ model: "x y; z", waiting: "bored", children: "3" }),
    {},
  );
});

check("a session that starts asking is one blocked hop, not one per heartbeat", () => {
  const pane = (tab: string, waiting?: string) => ({ tab, paneIndex: 0, waiting });
  assert.deepEqual(newlyAskingTabs([pane("a")], [pane("a", "permission"), pane("b", "ci")]), [
    { tab: "a", reason: "permission" },
  ]);
  assert.deepEqual(newlyAskingTabs([pane("A", "permission")], [pane("a", "permission")]), []);
  assert.deepEqual(newlyAskingTabs([pane("a", "permission")], [pane("a", "question")]), [
    { tab: "a", reason: "question" },
  ]);
  assert.deepEqual(newlyAskingTabs(null, null), []);
});

check("what the machine itself reports is in the list (PRD 6.5.1 point 5)", () => {
  const session = (over: Record<string, unknown>) => ({
    tool: "claude",
    id: "x",
    name: null,
    cwd: "/c",
    worktree: null,
    state: "unknown",
    startedAt: now - 60_000,
    pid: null,
    from: "cli",
    ...over,
  });
  const rows = buildSessionIndex({
    now,
    runs: [],
    snapshots: [
      {
        channel: "local",
        observedAt: new Date(now - 5_000),
        openTabs: ["Heidi"],
        panes: [{ tab: "Heidi", paneIndex: 0, cwd: "/w/Heidi" } as never],
        census: {
          readAt: now - 5_000,
          sessions: [
            // The hook already told of this one: the tool's own name and state win.
            session({
              id: "s-laptop",
              name: "kivvi onboarding",
              state: "waiting",
              cwd: "/Users/g/dev/kivvi",
            }),
            // Started in a terminal, no hook: new to the list.
            session({
              id: "s-outside",
              name: "receipts",
              state: "working",
              cwd: "/Users/g/dev/shop/api",
              worktree: "/Users/g/dev/shop",
            }),
            // A Codex process: listed as open, its state not claimed.
            session({ tool: "codex", id: "pid:5100", cwd: "/Users/g/dev/shop", from: "process" }),
            // In the live Loki PTY's folder: it is that PTY, not a second row.
            session({ id: "s-pty", cwd: "/w/Heidi" }),
          ] as never,
        },
      },
      // A machine that went quiet: its census is not now.
      {
        channel: "cloud",
        observedAt: new Date(now - 3_600_000),
        openTabs: [],
        panes: [],
        census: { readAt: now - 3_600_000, sessions: [session({ id: "s-old" })] as never },
      },
    ],
    hookSessions: [
      {
        sessionId: "s-laptop",
        projectKey: "kivvi",
        cwd: "/Users/g/dev/kivvi",
        agent: "claude",
        startedAt: new Date(now - 600_000),
        endedAt: null,
        updatedAt: new Date(now - 10_000),
      },
    ],
  });
  const by = (id: string) => rows.find((r) => r.id === id);
  assert.equal(by("hook:s-laptop")!.title, "kivvi onboarding");
  assert.equal(by("hook:s-laptop")!.state, "waiting");
  const outside = by("machine:local:claude:s-outside")!;
  assert.deepEqual(
    [
      outside.origin,
      outside.title,
      outside.state,
      outside.folder,
      outside.projectKey,
      outside.sessionId,
      outside.tab,
    ],
    ["machine_reported", "receipts", "working", "/Users/g/dev/shop", "shop", "s-outside", null],
  );
  const codex = by("machine:local:codex:pid:5100")!;
  assert.deepEqual([codex.provider, codex.state, codex.sessionId], ["codex", "idle", null]);
  assert.equal(
    rows.filter((r) => r.folder === "/w/Heidi").length,
    1,
    "the PTY's folder is one row",
  );
  assert.equal(
    rows.some((r) => r.id.includes("s-old")),
    false,
  );
  assert.equal(rows.length, 4);
});

check("a bare folder name is replaced by the project's real path", () => {
  const filled = fillMissingFolders(
    [
      {
        ...byId("cloud:Heidi"),
        id: "cloud:substrata-bare",
        tab: "substrata",
        projectKey: "substrata",
        folder: "substrata",
        liveness: "ended_resumable",
      },
    ],
    { cloud: { substrata: "/home/ubuntu/dev/substrata" } },
  );
  assert.equal(filled[0]?.folder, "/home/ubuntu/dev/substrata");
});

check("a known project folder is used even when the stored path was empty", () => {
  const filled = fillMissingFolders(
    [
      {
        ...byId("cloud:Heidi"),
        id: "cloud:substrata-ended",
        tab: "substrata",
        projectKey: "Substrata",
        folder: null,
        liveness: "ended_resumable",
      },
    ],
    { cloud: { substrata: "/home/ubuntu/dev/substrata" } },
  );
  assert.equal(filled[0]?.folder, "/home/ubuntu/dev/substrata");
});

check("a row with no folder takes the project's own folder", () => {
  const filled = fillMissingFolders(
    [
      {
        ...byId("cloud:Heidi"),
        id: "cloud:substrata-ended",
        tab: "substrata",
        projectKey: "substrata",
        folder: null,
        liveness: "ended_resumable",
      },
    ],
    { cloud: { substrata: "/home/ubuntu/dev/substrata" } },
  );
  assert.equal(filled[0]?.folder, "/home/ubuntu/dev/substrata");
});

check("a row with no folder takes the same project's recorded worktree", () => {
  const filled = fillMissingFolders([
    {
      ...byId("cloud:Heidi"),
      id: "cloud:heidi-ended",
      tab: "Heidi",
      folder: null,
      liveness: "ended_resumable",
    },
    byId("cloud:Heidi"),
  ]);
  const ended = filled.find((r) => r.id === "cloud:heidi-ended");
  assert.equal(ended?.folder, byId("cloud:Heidi").folder);
});

check("a crashed session stays listed, with where its work stands (R137.7)", () => {
  const folder = "/home/ubuntu/.loki/worktrees/loki-447ddf4d/447ddf4d";
  const rows = buildSessionIndex({
    snapshots: [
      {
        channel: "cloud",
        observedAt: fresh,
        openTabs: [],
        panes: [],
        ended: [
          {
            tab: "loki~447ddf4d",
            why: "crash",
            at: new Date(now - 60_000).toISOString(),
            folder,
            provider: "claude",
            outOfMemory: true,
          },
        ],
        worktrees: [{ folder, branch: "prd-remainder", commit: "fd0f25352 feat: links" }],
      },
    ],
    runs: [],
    now,
  } as unknown as Parameters<typeof buildSessionIndex>[0]);
  const row = rows.find((r) => r.tab === "loki~447ddf4d");
  assert.ok(row, "it is in the list");
  assert.notEqual(row.liveness, "live_pty");
  assert.equal(row.folder, folder);
  assert.equal(row.branch, "prd-remainder");
  assert.equal(row.lastCommit, "fd0f25352 feat: links");
  assert.equal(row.ended?.outOfMemory, true);
});

check("a session that prints after its run ended is working; a quiet one is not", () => {
  const stateWith = (printed: number, ended: number) =>
    buildSessionIndex({
      snapshots: [
        {
          channel: "cloud",
          observedAt: fresh,
          openTabs: ["Heidi~8ff7d94e"],
          panes: [
            {
              tab: "Heidi~8ff7d94e",
              paneIndex: 0,
              agentCli: "claude",
              lastOutputAt: new Date(now - printed).toISOString(),
            },
          ],
        },
      ],
      runs: [{ ...lane, finishedAt: new Date(now - ended), outcome: "success" }],
      now,
    } as unknown as Parameters<typeof buildSessionIndex>[0])[0]!.state;
  assert.equal(stateWith(10_000, 30 * 60_000), "working", "asked again after its run ended");
  assert.equal(stateWith(10_000, 20_000), "done", "its last words are not a new turn");
  assert.equal(stateWith(5 * 60_000, 30 * 60_000), "done", "quiet for five minutes");
});

check("a start that never found a place stops waiting after a day", () => {
  const stateAfter = (ms: number) =>
    buildSessionIndex({
      snapshots: [],
      runs: [
        {
          ...lane,
          startedAt: new Date(now - ms - 60_000),
          finishedAt: new Date(now - ms),
          outcome: "error",
          delivered: false,
          error: "builder-full",
        },
      ],
      now,
    })[0]!.state;
  assert.equal(stateAfter(60_000), "queued");
  assert.equal(stateAfter(6 * 24 * 60 * 60_000), "failed");
});

check("held starts wait for what the first in line waits for", () => {
  const a = { payload: { channel: "cloud", heldLane: "2 of 2 in use" } };
  const b = { payload: { channel: "cloud", heldLane: "6.5 GB free" } };
  const c = { payload: { channel: "local", heldLane: "low memory" } };
  const d = { payload: { channel: "cloud", heldReason: "no place report" } };
  const said = heldReasons([a, b, c, d]);
  assert.deepEqual(
    [a, b, c, d].map((r) => said.get(r)),
    ["2 of 2 in use", "2 of 2 in use", "low memory", undefined],
  );
});

// 1 Jan 2027: the session that built loki#2057 was listed as failed while it
// worked. Its tab is the project's, `loki`; the newest run on that name (31
// Dec) never reached an agent, and that run's session ended with a restart.
{
  const at = Date.parse("2027-01-01T08:10:00Z");
  const failed = run({
    id: "50744182-0000-4000-8000-000000000001",
    projectKey: "loki",
    startedAt: new Date("2026-12-31T14:03:00Z"),
    finishedAt: new Date("2026-12-31T14:04:00Z"),
    outcome: "failure",
    error: "Dispatch failed before the prompt reached the agent: no generation",
    title: "yesterday's task",
  });
  const end = (over: object = {}) => ({
    tab: "loki",
    why: "runner-restart" as const,
    at: "2026-12-31T14:36:30Z",
    unexpected: false,
    ...over,
  });
  const report = (pane: object, ended = [end()], openTabs = ["loki"]): IndexSnapshot => ({
    channel: "cloud",
    observedAt: new Date(at - 5_000),
    openTabs,
    panes: [{ tab: "loki", paneIndex: 0, agentCli: "claude", ...pane }] as IndexSnapshot["panes"],
    ended,
  });
  const printing = { lastOutputAt: new Date(at - 7_000).toISOString() };
  const quiet = { lastOutputAt: new Date(at - 3_600_000).toISOString() };
  const open = (snap: IndexSnapshot, r: IndexRun | null = failed) =>
    openSessionOf({ snapshots: [snap], channel: "cloud", tab: "loki", run: r, now: at });

  check("the incident: a working session does not take an earlier session's failure", () => {
    assert.deepEqual(open(report(printing)), {
      state: "working",
      waitingReason: null,
      ownRun: false,
    });
    const [row] = buildSessionIndex({ snapshots: [report(printing)], runs: [failed], now: at });
    assert.equal(row.state, "working");
    assert.equal(row.runId, null, "nor its run");
    assert.notEqual(row.title, "yesterday's task", "nor its task");
  });

  check("its own failed run stays its own, and the session's work still shows", () => {
    assert.equal(open(report(quiet, []))?.ownRun, true);
    assert.equal(open(report(printing, []))?.state, "working");
    assert.equal(open(report(quiet, [end({ at: "2026-12-31T13:00:00Z" })]))?.ownRun, true);
    assert.equal(
      open(report(quiet, [end({ resumedAt: "2026-12-31T14:37:00Z" })]))?.ownRun,
      true,
      "a session Loki brought back is the same session",
    );
    assert.equal(open(report({ ...quiet, waiting: "permission" }))?.state, "waiting");
  });

  check("no fresh report of the tab: nothing is claimed about it", () => {
    assert.equal(open(report(printing, [end()], ["Heidi"])), null);
    assert.equal(open({ ...report(printing), observedAt: new Date(at - 86_400_000) }), null);
  });
}

console.log(`session-index: ${n} checks ok`);
