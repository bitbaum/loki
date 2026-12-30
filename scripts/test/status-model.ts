// The one status model (src/lib/status/model.ts, redesign PRD 2.1 and R1).
// Run: npx tsx scripts/test/status-model.ts
import assert from "node:assert/strict";
import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";
import {
  aiToolStatusOf,
  diskLine,
  memoryLine,
  swapLine,
  machineLine,
  machineMenuLine,
  machineStatusOf,
  presenceOf,
  usageLine,
  sessionLine,
  sessionStatusOf,
  WORKING_WINDOW_MS,
  type StatusSnapshot,
} from "@/lib/status/model";

const now = new Date("2026-12-10T17:00:00.000Z");
const ago = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();

const snapshot = (over: Partial<StatusSnapshot> = {}): StatusSnapshot => ({
  channel: "local",
  observedAt: ago(5_000),
  runnerVersion: "1.2.3",
  machine: { hostname: "g-latitudee7470", load1: 0.4, memTotalMb: 16000, memAvailableMb: 9000 },
  powerSource: "ac",
  panes: [],
  aiTools: null,
  ...over,
});

// ── A machine with a fresh heartbeat is never Off ───────────────────────────
{
  // The 9 Dec audit: a laptop shown "Off" while "Working on 1 session".
  const m = machineStatusOf(
    snapshot({ panes: [{ tab: "loki", agentCli: "claude", lastOutputAt: ago(30_000) }] }),
    { connected: false, now },
  );
  assert.equal(m.on, true);
  assert.equal(m.takesWork, false, "its channel is down: on, and not taking new work");
  assert.equal(machineLine(m), "This computer is reporting, but Loki cannot send it work.");
  assert.equal(machineMenuLine(m).split(" · ")[0], "not connected");
  // It is a finding, with what it means and what to do (11 Dec 2026: a
  // laptop reported for hours while everything typed to it was dropped).
  assert.ok(
    m.care.some(
      (c) =>
        c.level === "bad" &&
        /reports but is not connected: what is typed or sent to it from Loki does not arrive\./.test(
          c.text,
        ),
    ),
  );
  assert.equal(m.sessions.length, 1);

  const connected = machineStatusOf(
    snapshot({ panes: [{ tab: "loki", agentCli: "claude", lastOutputAt: ago(30_000) }] }),
    { connected: true, now },
  );
  assert.equal(machineLine(connected), "Working on 1 session");
  assert.equal(machineLine(machineStatusOf(snapshot(), { connected: true, now })), "On");
}
// A connection flag with no fresh heartbeat does not make a machine On.
{
  const m = machineStatusOf(snapshot({ observedAt: ago(RUNNER_OFFLINE_THRESHOLD_MS + 1) }), {
    connected: true,
    now,
  });
  assert.equal(m.on, false);
  assert.equal(m.takesWork, false);
  assert.equal(machineLine(m), "Off");
  // What it last said about itself is not shown as true now.
  assert.equal(m.load1, null);
  assert.equal(m.memoryFreeMb, null);
  assert.equal(m.power, null);
  assert.deepEqual(m.sessions, []);
  assert.ok(m.lastSeen, "when it was last seen is kept");
}
assert.equal(
  machineLine(machineStatusOf(snapshot({ observedAt: null }), { connected: false, now })),
  "Never connected",
);

// ── A machine is named by its own name ──────────────────────────────────────
assert.equal(machineStatusOf(snapshot(), { connected: true, now }).name, "g-latitudee7470");
assert.equal(
  machineStatusOf(snapshot({ channel: "cloud", machine: { hostname: "bitbaum" } }), {
    connected: true,
    now,
  }).name,
  "Loki Cloud",
);
// No name reported is null, never a made-up label.
assert.equal(machineStatusOf(snapshot({ machine: null }), { connected: true, now }).name, null);

// ── Missing is never zero ───────────────────────────────────────────────────
{
  const m = machineStatusOf(snapshot({ machine: { hostname: "x" } }), { connected: true, now });
  assert.equal(m.load1, null);
  assert.equal(m.memoryFreeMb, null);
  assert.equal(m.memoryTotalMb, null);
  assert.equal(m.aiTools, null, "no list sent is not an empty list");
  assert.deepEqual(
    machineStatusOf(snapshot({ aiTools: [] }), { connected: true, now }).aiTools,
    [],
  );
  // A real zero is a zero.
  assert.equal(
    machineStatusOf(snapshot({ machine: { load1: 0 } }), { connected: true, now }).load1,
    0,
  );
}

// ── Sessions ────────────────────────────────────────────────────────────────
{
  const working = sessionStatusOf(
    { tab: "a", agentCli: "claude", lastOutputAt: ago(WORKING_WINDOW_MS - 1_000) },
    now,
  );
  assert.equal(working.state, "working");
  assert.equal(sessionLine(working, null), "Working");

  const idle = sessionStatusOf(
    { tab: "a", agentCli: "claude", lastOutputAt: ago(WORKING_WINDOW_MS) },
    now,
  );
  assert.equal(idle.state, "idle");
  assert.equal(idle.since, ago(WORKING_WINDOW_MS), "idle since it last printed");
  assert.equal(sessionLine(idle, "10 minutes ago"), "Idle since 10 minutes ago");

  // No output time is unknown, never Working by default.
  const unknown = sessionStatusOf({ tab: "a", agentCli: "claude" }, now);
  assert.equal(unknown.state, "unknown");
  assert.equal(sessionLine(unknown, null), "Open");

  // Asking outranks a recent print; only a real permission prompt says so.
  const asking = sessionStatusOf(
    { tab: "a", agentCli: "claude", waiting: "permission", lastOutputAt: ago(1_000) },
    now,
  );
  assert.equal(asking.state, "waiting");
  assert.equal(sessionLine(asking, null), "Asking for permission");
  assert.equal(
    sessionLine(sessionStatusOf({ tab: "a", waiting: "question" }, now), null),
    "Waiting for your answer",
  );
  assert.equal(
    sessionLine(sessionStatusOf({ tab: "a", waiting: "sign_in" }, now), null),
    "Needs a sign-in",
  );

  // Waiting on a background task, or its turn for a heavy step, is working
  // even when the screen has been quiet past the window.
  assert.equal(
    sessionStatusOf({ tab: "a", waiting: "ci", lastOutputAt: ago(WORKING_WINDOW_MS * 3) }, now)
      .state,
    "working",
  );
  assert.equal(
    sessionStatusOf(
      {
        tab: "a",
        heavyLockWaitSince: ago(WORKING_WINDOW_MS * 2),
        lastOutputAt: ago(WORKING_WINDOW_MS * 2),
      },
      now,
    ).state,
    "working",
  );

  // The AI tool and model come from the session, never a default.
  assert.equal(unknown.model, null);
  assert.equal(sessionStatusOf({ tab: "a" }, now).aiTool, null);
  assert.equal(
    sessionStatusOf({ tab: "a", agentCli: "codex", model: "gpt-5" }, now).model,
    "gpt-5",
  );
}
// A session's AI tool is shown by name: the machine's own list first, then
// the caller's names, then the id as sent.
{
  const m = machineStatusOf(
    snapshot({
      panes: [
        { tab: "a", agentCli: "claude" },
        { tab: "b", agentCli: "codex" },
        { tab: "c", agentCli: "astra" },
      ],
      aiTools: [
        { id: "claude", label: "Claude Code", installed: true, auth: "login", healthy: true },
      ],
    }),
    { connected: true, now, aiToolNames: { codex: "Codex", claude: "ignored" } },
  );
  assert.deepEqual(
    m.sessions.map((s) => s.aiTool),
    ["Claude Code", "Codex", "astra"],
  );
}
// A shell pane is not a session.
assert.equal(
  machineStatusOf(snapshot({ panes: [{ tab: "sh" }, { tab: "a", agentCli: "claude" }] }), {
    connected: true,
    now,
  }).sessions.length,
  1,
);

// Census working sessions count even when the pane list is empty.
{
  const m = machineStatusOf(
    snapshot({
      machine: {
        hostname: "cloud",
        sessions: {
          readAt: now.getTime(),
          sessions: [
            {
              tool: "claude",
              id: "s1",
              name: "loki",
              cwd: "/opt/loki",
              worktree: null,
              state: "working",
              startedAt: now.getTime(),
              pid: 9,
              from: "cli",
            },
          ],
        },
      },
    }),
    { connected: true, now },
  );
  assert.equal(m.sessions.length, 1);
  assert.equal(m.sessions[0]?.state, "working");
}

// ── AI tools ────────────────────────────────────────────────────────────────
const tool = {
  id: "claude",
  label: "Claude Code",
  installed: true,
  auth: "login" as const,
  healthy: true,
};
assert.equal(aiToolStatusOf(tool).state, "ready");
assert.equal(aiToolStatusOf({ ...tool, auth: "none" }).state, "unknown");
assert.equal(
  aiToolStatusOf({
    ...tool,
    auth: "none",
    probe: { ok: false, detail: "Please sign in again" },
  }).state,
  "signed-out",
);
assert.equal(aiToolStatusOf({ ...tool, installed: false }).state, "not-installed");
assert.equal(aiToolStatusOf({ ...tool, healthy: false }).state, "not-working");
assert.equal(aiToolStatusOf({ ...tool, disabled: true }).state, "turned-off");
assert.equal(aiToolStatusOf(tool).name, "Claude Code");

// ── Disk and swap come from the machine's own heartbeat (PRD 7.3.1) ─────────
{
  // The laptop on 10 Dec at 10:46: 6.7 GB free of 233 GB, swap 96%.
  const laptop = machineStatusOf(
    snapshot({
      machine: {
        hostname: "g-latitudee7470",
        cpus: 4,
        load1: 1.2,
        memTotalMb: 31900,
        memAvailableMb: 9000,
        diskTotalMb: 233 * 1024,
        diskFreeMb: 6.7 * 1024,
        swapTotalMb: 19000,
        swapFreeMb: 760,
      },
    }),
    { connected: true, now },
  );
  assert.equal(diskLine(laptop), "6.7 GB free of 233 GB");
  assert.equal(swapLine(laptop), "Swap 96% used");
  assert.equal(memoryLine(laptop), "8.8 GB free of 31 GB");
  // The acceptance of 7.3.1: the card says so, with the read time.
  assert.equal(laptop.care[0]!.kind, "fix");
  assert.match(laptop.care[0]!.text, /^Disk 97% full, 6\.7 GB free · read \d\d:\d\d/);
  assert.match(laptop.care[1]!.text, /^Swap 96% used/);

  // A runner that does not send them: not reported, and no suggestion made up.
  const old = machineStatusOf(snapshot(), { connected: true, now });
  assert.equal(old.disk, null);
  assert.equal(old.swap, null);
  assert.equal(diskLine(old), null);
  assert.equal(swapLine(old), null);
  assert.deepEqual(old.care, []);

  // A machine with no swap says so; that is a reading, not a gap.
  const noSwap = machineStatusOf(
    snapshot({
      machine: {
        hostname: "x",
        memTotalMb: 8000,
        memAvailableMb: 6000,
        swapTotalMb: 0,
        swapFreeMb: 0,
      },
    }),
    { connected: true, now },
  );
  assert.equal(swapLine(noSwap), "No swap");
  assert.deepEqual(noSwap.care, []);

  // Off: the disk's last reading stays; swap and memory are not claimed.
  const off = machineStatusOf(
    snapshot({
      observedAt: ago(RUNNER_OFFLINE_THRESHOLD_MS + 60_000),
      machine: {
        hostname: "g-latitudee7470",
        memTotalMb: 31900,
        memAvailableMb: 9000,
        diskTotalMb: 233 * 1024,
        diskFreeMb: 60 * 1024,
        swapTotalMb: 19000,
        swapFreeMb: 760,
      },
    }),
    { connected: false, now },
  );
  assert.equal(diskLine(off), "60 GB free of 233 GB");
  assert.equal(off.swap, null);
  // A person's computer that is off is not a finding.
  assert.deepEqual(off.care, []);
  // Loki Cloud going quiet is one.
  const cloudOff = machineStatusOf(
    snapshot({ channel: "cloud", observedAt: ago(RUNNER_OFFLINE_THRESHOLD_MS + 60_000) }),
    { connected: false, now },
  );
  assert.match(cloudOff.care[0]!.text, /^No word from Loki Cloud since/);
}

// ── A session the machine stopped itself is told for a day ──────────────────
{
  const m = machineStatusOf(
    snapshot({
      machine: {
        hostname: "bitbaum",
        memTotalMb: 16000,
        memAvailableMb: 6000,
        stopped: [
          { tab: "loki~3e3e35b2", why: "not-answering", at: ago(60_000) },
          { tab: "heidi", why: "over-memory", at: ago(25 * 3_600_000) },
        ],
      },
    }),
    { connected: true, now },
  );
  assert.deepEqual(
    m.stopped.map((s) => s.tab),
    ["loki~3e3e35b2"],
  );
}

// ── Usage: out when a run said so, otherwise unknown, never full (PRD 7.9) ──
{
  assert.deepEqual(aiToolStatusOf(tool).usage, { state: "unknown" });
  assert.equal(usageLine(aiToolStatusOf(tool).usage), "Usage unknown");
  const out = aiToolStatusOf(tool, "You've hit your limit · resets 3am");
  assert.equal(out.usage.state, "out");
  assert.equal(usageLine(out.usage), "Out for now");
  const m = machineStatusOf(
    snapshot({ aiTools: [tool, { ...tool, id: "codex", label: "Codex" }] }),
    { connected: true, now, outOfQuota: { codex: "usage limit reached" } },
  );
  assert.deepEqual(
    m.aiTools!.map((t) => [t.id, t.usage.state]),
    [
      ["claude", "unknown"],
      ["codex", "out"],
    ],
  );
}

// ── Which machines take work, from the same model ───────────────────────────
{
  const on = machineStatusOf(snapshot({ channel: "cloud" }), { connected: true, now });
  const notConnected = machineStatusOf(snapshot(), { connected: false, now });
  assert.deepEqual(presenceOf({ machines: [on, notConnected] }), {
    cloud: true,
    local: false,
    any: true,
  });
  assert.deepEqual(presenceOf({ machines: [] }), { cloud: false, local: false, any: false });
}

// Waiting or unreported census records in one folder are not a shared-folder warning.
{
  const waiting = (id: string, state: "waiting" | "unknown") => ({
    tool: "claude",
    id,
    name: id,
    cwd: "/home/ubuntu/dev/loki",
    worktree: "/home/ubuntu/dev/loki",
    state,
    startedAt: null,
    pid: 42,
    from: "cli" as const,
  });
  const m = machineStatusOf(
    snapshot({
      channel: "cloud",
      machine: {
        hostname: "cloud",
        sessions: {
          readAt: now.getTime(),
          sessions: [waiting("a", "waiting"), waiting("b", "waiting"), waiting("c", "unknown")],
        },
      },
    }),
    { connected: true, now },
  );
  assert.equal(
    m.care.some((c) => /sessions are working/.test(c.text)),
    false,
  );
}

// Idle census records in one folder are not a shared-folder warning.
{
  const idle = (id: string) => ({
    tool: "claude",
    id,
    name: id,
    cwd: "/home/ubuntu/dev/loki",
    worktree: "/home/ubuntu/dev/loki",
    state: "idle" as const,
    startedAt: null,
    pid: null,
    from: "cli" as const,
  });
  const m = machineStatusOf(
    snapshot({
      channel: "cloud",
      machine: {
        hostname: "cloud",
        sessions: { readAt: now.getTime(), sessions: [idle("a"), idle("b"), idle("c")] },
      },
    }),
    { connected: true, now },
  );
  assert.equal(
    m.care.some((c) => /sessions are working/.test(c.text)),
    false,
  );
}

console.log("status-model: ok");
