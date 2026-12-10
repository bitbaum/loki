// The one status model (src/lib/status/model.ts, redesign PRD 2.1 and R1).
// Run: npx tsx scripts/test/status-model.ts
import assert from "node:assert/strict";
import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";
import {
  aiToolStatusOf,
  machineLine,
  machineStatusOf,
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
  assert.equal(machineLine(m), "On, not taking new work");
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
  assert.equal(sessionLine(unknown, null), "State not reported");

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

// ── AI tools ────────────────────────────────────────────────────────────────
const tool = {
  id: "claude",
  label: "Claude Code",
  installed: true,
  auth: "login" as const,
  healthy: true,
};
assert.equal(aiToolStatusOf(tool).state, "ready");
assert.equal(aiToolStatusOf({ ...tool, auth: "none" }).state, "signed-out");
assert.equal(aiToolStatusOf({ ...tool, installed: false }).state, "not-installed");
assert.equal(aiToolStatusOf({ ...tool, healthy: false }).state, "not-working");
assert.equal(aiToolStatusOf({ ...tool, disabled: true }).state, "turned-off");
assert.equal(aiToolStatusOf(tool).name, "Claude Code");

console.log("status-model: ok");
