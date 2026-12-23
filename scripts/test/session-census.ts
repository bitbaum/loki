// Every AI tool session on a machine as one list (lib/agents/session-census;
// redesign PRD 6.5.1 point 5, items R12.1a and R9.2).
import assert from "node:assert/strict";
import fs from "node:fs";
import { machineStatusOf } from "../../src/lib/status/model";
import {
  CENSUS_STATE,
  censusLine,
  holderSentence,
  mergeCensus,
  parseClaudeAgents,
  sanitizeCensus,
  liveCensusSession,
  sharedWorktrees,
  worktreeHolder,
  workingCensusSession,
} from "../../src/lib/agents/session-census";

// The shape `claude agents --json` printed on 13 Dec 2026 (Claude Code
// 2.1.332): three sessions, one with pid and status. Names and folders are
// fixtures; the field names and kinds are the real ones.
const real = JSON.stringify([
  {
    id: "a1b2c3d4",
    cwd: "/home/u",
    kind: "background",
    startedAt: 1765500000000,
    sessionId: "11111111-1111-4111-8111-111111111111",
    name: "notes",
    state: "blocked",
  },
  {
    id: "b2c3d4e5",
    cwd: "/home/u/.loki/worktrees/shop/run1",
    kind: "background",
    startedAt: 1765500100000,
    sessionId: "22222222-2222-4222-8222-222222222222",
    name: "checkout",
    state: "blocked",
  },
  {
    id: "c3d4e5f6",
    cwd: "/home/u/.loki/worktrees/shop/run2",
    kind: "background",
    startedAt: 1765500200000,
    sessionId: "33333333-3333-4333-8333-333333333333",
    name: "receipts",
    state: "working",
    pid: 4242,
    status: "busy",
  },
]);
const listed = parseClaudeAgents(real);
assert.deepEqual(
  listed.map((s) => [s.tool, s.id.slice(0, 8), s.name, s.state, s.pid, s.from]),
  [
    ["claude", "11111111", "notes", "waiting", null, "cli"],
    ["claude", "22222222", "checkout", "waiting", null, "cli"],
    ["claude", "33333333", "receipts", "working", 4242, "cli"],
  ],
);
assert.equal(listed[2]!.startedAt, 1765500200000);
// Output that is not the list gives none; a state it does not know is unknown, not a guess.
assert.deepEqual(parseClaudeAgents("Error: not signed in"), []);
assert.deepEqual(parseClaudeAgents("{}"), []);
assert.equal(
  parseClaudeAgents(JSON.stringify([{ sessionId: "x", cwd: "/a", state: "compacting" }]))[0]!.state,
  "unknown",
);
assert.deepEqual(
  parseClaudeAgents(JSON.stringify([{ sessionId: "x" }, null, 3])),
  [],
  "an entry with no folder is not a session",
);

// ── Merged with the running processes of every AI tool ──────────────────────
const top = (cwd: string) =>
  cwd.startsWith("/home/u/.loki/worktrees/shop/run")
    ? cwd
    : cwd === "/home/u/dev/shop/src"
      ? "/home/u/dev/shop"
      : null;
const merged = mergeCensus(
  listed,
  [
    { agentId: "claude", cwd: "/home/u/.loki/worktrees/shop/run2", pid: 4242 }, // the listed one
    { agentId: "claude", cwd: "/home/u/.loki/worktrees/shop/run1", pid: 4300 }, // an attached window of a listed one
    { agentId: "claude", cwd: "/tmp/x", pid: 4400 }, // a helper: Claude's own list accounts for Claude
    { agentId: "codex", cwd: "/home/u/dev/shop/src", pid: 5100 },
    { agentId: "grok", cwd: "/home/u/dev/shop/src", pid: 5200 },
  ],
  top,
);
assert.deepEqual(
  merged.map((s) => [s.tool, s.id.startsWith("pid:") ? s.id : s.name, s.worktree, s.from]),
  [
    ["claude", "notes", null, "cli"],
    ["claude", "checkout", "/home/u/.loki/worktrees/shop/run1", "cli"],
    ["claude", "receipts", "/home/u/.loki/worktrees/shop/run2", "cli"],
    ["codex", "pid:5100", "/home/u/dev/shop", "process"],
    ["grok", "pid:5200", "/home/u/dev/shop", "process"],
  ],
);
// A tool with no list of its own: each process is a session, state unknown.
assert.equal(merged[3]!.state, "unknown");
// With Claude's list unread (the command failed), its processes are what is known.
assert.equal(mergeCensus([], [{ agentId: "claude", cwd: "/a", pid: 1 }]).length, 1);

// ── One writing session per worktree ────────────────────────────────────────
// A new session in a subfolder of the shop's checkout: Codex already works there.
const holder = worktreeHolder(merged, {
  worktree: "/home/u/dev/shop",
  cwd: "/home/u/dev/shop/api",
});
assert.equal(holder?.tool, "codex");
assert.equal(
  holderSentence(holder!, "Codex"),
  "A Codex session is already working in /home/u/dev/shop. Two sessions in one folder overwrite each other's work: give this one a worktree of its own.",
);
assert.match(
  holderSentence(merged[1]!, "Claude Code"),
  /^"checkout" is already working in \/home\/u\/\.loki\/worktrees\/shop\/run1\./,
);
// A worktree of its own is free; a session is not its own conflict.
assert.equal(
  worktreeHolder(merged, {
    worktree: "/home/u/.loki/worktrees/shop/run3",
    cwd: "/home/u/.loki/worktrees/shop/run3",
  }),
  null,
);
assert.equal(worktreeHolder(merged, merged[1]!, merged[1]!.id), null);
// A folder that is no repository is held by its own path.
assert.equal(
  worktreeHolder([{ ...merged[0]!, state: "waiting" }], { worktree: null, cwd: "/home/u" })?.name,
  "notes",
);
// "notes" is in Claude's list as blocked with no process left: it ended, it
// waits for nobody and holds no folder (R74). "checkout" has a process in its
// folder and is still there.
assert.equal(merged[0]!.state, "ended");
assert.equal(merged[1]!.state, "waiting");
assert.equal(liveCensusSession(merged[0]!), false);
assert.equal(worktreeHolder(merged, { worktree: null, cwd: "/home/u" }), null);
assert.match(
  censusLine({ readAt: 1, sessions: merged }, () => null),
  /^4 sessions: .* · 1 ended$/,
);
// Codex and Grok in one checkout, state not reported: not counted as working.
assert.deepEqual(sharedWorktrees(merged), []);
assert.equal(workingCensusSession(merged[3]!), false);
// Two sessions the tool reports as working in one folder are the warning.
const workingPair = [
  {
    tool: "codex",
    id: "pid:5100",
    name: null,
    cwd: "/home/u/dev/shop",
    worktree: "/home/u/dev/shop",
    state: "working" as const,
    startedAt: null,
    pid: 5100,
    from: "process" as const,
  },
  {
    tool: "grok",
    id: "pid:5200",
    name: null,
    cwd: "/home/u/dev/shop",
    worktree: "/home/u/dev/shop",
    state: "working" as const,
    startedAt: null,
    pid: 5200,
    from: "process" as const,
  },
];
assert.deepEqual(
  sharedWorktrees(workingPair).map((w) => [w.worktree, w.sessions.map((s) => s.tool)]),
  [["/home/u/dev/shop", ["codex", "grok"]]],
);
// Finished or idle records in one folder are not live sessions.
assert.equal(
  sharedWorktrees([
    {
      tool: "claude",
      id: "old-1",
      name: "done",
      cwd: "/home/ubuntu/dev/loki",
      worktree: "/home/ubuntu/dev/loki",
      state: "idle",
      startedAt: null,
      pid: null,
      from: "cli",
    },
    {
      tool: "claude",
      id: "old-2",
      name: "also done",
      cwd: "/home/ubuntu/dev/loki",
      worktree: "/home/ubuntu/dev/loki",
      state: "idle",
      startedAt: null,
      pid: null,
      from: "cli",
    },
  ]).length,
  0,
);
assert.equal(liveCensusSession(merged[3]!), true);
assert.equal(workingCensusSession(merged[2]!), true);
assert.equal(
  liveCensusSession({
    tool: "claude",
    id: "old-1",
    name: "done",
    cwd: "/home/ubuntu/dev/loki",
    worktree: "/home/ubuntu/dev/loki",
    state: "idle",
    startedAt: null,
    pid: null,
    from: "cli",
  }),
  false,
);

// ── What the server stores is bounded and typed ─────────────────────────────
const stored = sanitizeCensus({
  readAt: 1765500300000,
  sessions: [
    ...merged,
    { tool: "x" },
    "junk",
    { tool: "t", id: "i", cwd: "/c", state: "exploded", name: "n".repeat(500) },
  ],
});
assert.equal(stored!.sessions.length, 6);
assert.equal(stored!.sessions[5]!.state, "unknown");
assert.equal(stored!.sessions[5]!.name!.length, 120);
assert.equal(
  sanitizeCensus({
    readAt: 1,
    sessions: Array.from({ length: 500 }, (_, i) => ({ tool: "t", id: String(i), cwd: "/c" })),
  })!.sessions.length,
  100,
);
assert.equal(sanitizeCensus(null), null);
assert.equal(sanitizeCensus({ sessions: [] }), null, "a census with no read time is not one");

// ── In words, for a machine's card ──────────────────────────────────────────
const names: Record<string, string> = { claude: "Claude Code", codex: "Codex" };
assert.equal(
  censusLine({ readAt: 1, sessions: merged }, (t) => names[t] ?? null),
  "4 sessions: 2 Claude Code, 1 Codex, 1 grok · 1 ended",
);
assert.equal(
  censusLine({ readAt: 1, sessions: [] }, () => null),
  "No AI tool session",
);
assert.equal(
  censusLine({ readAt: 1, sessions: [merged[2]!] }, (t) => names[t] ?? null),
  "1 session: 1 Claude Code",
);
assert.equal(CENSUS_STATE.unknown, "Open");

// ── Through the status model: carried while the machine is on, and a folder
//    two sessions share is a finding ────────────────────────────────────────
{
  const now = new Date("2026-12-13T09:00:00Z");
  const snapshot = (observedAt: Date) => ({
    channel: "local",
    observedAt,
    runnerVersion: "0.8.79",
    machine: {
      hostname: "laptop",
      cpus: 4,
      memTotalMb: 16000,
      memAvailableMb: 8000,
      sessions: { readAt: now.getTime(), sessions: merged },
    },
    powerSource: "ac",
    panes: [],
    aiTools: null,
  });
  const on = machineStatusOf(snapshot(new Date(now.getTime() - 20_000)) as never, {
    connected: true,
    now,
  });
  assert.equal(on.census?.sessions.length, 5);
  assert.ok(
    !on.care.some((c) => /sessions are working in/.test(c.text)),
    "unknown process sessions in one folder are not a shared-folder warning",
  );
  const workingOn = machineStatusOf(
    {
      ...snapshot(new Date(now.getTime() - 20_000)),
      machine: {
        hostname: "laptop",
        cpus: 4,
        memTotalMb: 16000,
        memAvailableMb: 8000,
        sessions: { readAt: now.getTime(), sessions: workingPair },
      },
    } as never,
    { connected: true, now },
  );
  assert.ok(
    workingOn.care.some(
      (c) =>
        c.text ===
        "2 sessions are working in /home/u/dev/shop at once. They overwrite each other's files and commits: give each a worktree of its own.",
    ),
  );
  // A machine that went quiet: what it last said about its sessions is not shown as now.
  const off = machineStatusOf(snapshot(new Date(now.getTime() - 3 * 3_600_000)) as never, {
    connected: false,
    now,
  });
  assert.equal(off.census, null);
  assert.ok(!off.care.some((c) => /sessions are working in/.test(c.text)));
}
// Live 22 Dec 2026: 13 Loki Cloud sessions listed, mostly waiting or not
// reported, nothing being built. A pid on a waiting session is not working.
{
  const folder = "/home/ubuntu/dev/loki";
  const listed = Array.from({ length: 13 }, (_, i) => ({
    tool: "claude",
    id: `cloud-${i}`,
    name: `session ${i}`,
    cwd: folder,
    worktree: folder,
    state: (i < 10 ? "waiting" : "unknown") as "waiting" | "unknown",
    startedAt: null,
    pid: 1000 + i,
    from: "cli" as const,
  }));
  assert.equal(sharedWorktrees(listed).length, 0);
  const now = new Date("2026-12-22T08:44:00Z");
  const live = machineStatusOf(
    {
      channel: "cloud",
      observedAt: new Date(now.getTime() - 20_000),
      runnerVersion: "box",
      machine: {
        hostname: "bitbaum",
        sessions: { readAt: now.getTime(), sessions: listed },
      },
      powerSource: null,
      panes: [],
      aiTools: null,
    } as never,
    { connected: true, now },
  );
  assert.equal(
    live.care.some((c) => /sessions are working/.test(c.text)),
    false,
    "waiting Loki Cloud sessions are not called working",
  );
  const laptopUnknown = Array.from({ length: 8 }, (_, i) => ({
    tool: "claude",
    id: `pid:${2000 + i}`,
    name: null,
    cwd: "/home/g",
    worktree: "/home/g",
    state: "unknown" as const,
    startedAt: null,
    pid: 2000 + i,
    from: "process" as const,
  }));
  assert.equal(sharedWorktrees(laptopUnknown).length, 0);
}

// The machine asks Claude's own list, with a time limit, at most once a minute.
const gather = fs.readFileSync("desktop/src/main/session-census.ts", "utf8");
assert.match(gather, /run\('claude', \['agents', '--json'\]\)/);
assert.match(gather, /timeout: COMMAND_TIMEOUT_MS/);
assert.match(gather, /now - census\.readAt < REREAD_MS/);
console.log("session-census: ok");
