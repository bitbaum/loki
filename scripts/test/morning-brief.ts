// The morning brief (lib/inbox/morning-brief, redesign PRD 6.3): its
// acceptance, line by line. Pure.
import assert from "node:assert/strict";
import { briefGreeting, morningBrief, overnightWindow } from "../../src/lib/inbox/morning-brief";
import { machineStatusOf } from "../../src/lib/status/model";

const now = new Date("2026-12-10T07:55:00Z"); // 08:55 in Zurich
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const clock = (t: number) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Zurich",
  }).format(new Date(t));

const machine = (panes: Parameters<typeof machineStatusOf>[0]["panes"], disk?: [number, number]) =>
  machineStatusOf(
    {
      channel: "local",
      observedAt: ago(20_000),
      runnerVersion: "0.8.77",
      machine: {
        hostname: "g-latitudee7470",
        memTotalMb: 31900,
        memAvailableMb: 13000,
        ...(disk ? { diskTotalMb: disk[0], diskFreeMb: disk[1] } : {}),
      },
      powerSource: "ac",
      panes,
      aiTools: [
        { id: "claude", label: "Claude Code", installed: true, auth: "login", healthy: true },
      ],
    },
    { connected: true, now },
  );
const status = (machines: ReturnType<typeof machine>[]) => ({
  machines,
  readAt: now.toISOString(),
});

// With no session producing output: nothing is being built, and the check time.
{
  const lines = morningBrief({
    overnight: null,
    needsYou: null,
    status: status([
      machine([{ tab: "heidi", agentCli: "claude", lastOutputAt: ago(3 * 3_600_000) }]),
    ]),
    clock,
  });
  assert.deepEqual(
    lines.map((l) => [l.id, l.text, l.aside]),
    [["being-built", "Nothing is running right now.", "Checked 08:55."]],
  );
}

// With one working session: its name, the AI tool and the machine by its real name.
{
  const lines = morningBrief({
    overnight: null,
    needsYou: null,
    status: status([
      machine([
        { tab: "loki~7ab92eba", agentCli: "claude", label: "Redesign", lastOutputAt: ago(30_000) },
      ]),
    ]),
    clock,
  });
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.text, "Loki: Redesign on Claude Code, g-latitudee7470.");
  assert.doesNotMatch(lines[0]!.text, /your computer|this computer/i);
}

// Two working: the first, and how many more.
{
  const lines = morningBrief({
    overnight: null,
    needsYou: null,
    status: status([
      machine([
        { tab: "loki", agentCli: "claude", lastOutputAt: ago(30_000) },
        { tab: "heidi", agentCli: "claude", lastOutputAt: ago(60_000) },
      ]),
    ]),
    clock,
  });
  assert.equal(lines[0]!.text, "Loki on Claude Code, g-latitudee7470, and 1 more.");
}

// All four, in their fixed order; a machine in trouble with its reading and time.
{
  const lines = morningBrief({
    overnight: { succeeded: 4, failed: 1, other: 0 },
    needsYou: {
      top: { label: "Botsmann: 6 runs ran out of time", href: "/inbox#failed" },
      total: 12,
    },
    status: status([machine([], [233 * 1024, 6.7 * 1024])]),
    clock,
  });
  assert.deepEqual(
    lines.map((l) => l.id),
    ["overnight", "needs-you", "being-built", "machines"],
  );
  assert.equal(lines[0]!.text, "Loki finished 5 runs: 4 done, 1 failed.");
  assert.equal(lines[1]!.text, "Botsmann: 6 runs ran out of time.");
  assert.equal(lines[1]!.aside, "Start there; 11 more below.");
  // The fact by itself; when it was read and what to do follow it, quieter.
  assert.equal(lines[3]!.text, "g-latitudee7470: Disk 97% full, 6.7 GB free.");
  assert.match(lines[3]!.aside ?? "", /^Read 08:5\d/);
  assert.equal(lines[3]!.tone, "bad");
  // Each line opens the place where you act.
  assert.deepEqual(
    lines.map((l) => l.href),
    ["/activity", "/inbox#failed", "/terminal", "/compute"],
  );
}

// Nine runs that all failed did not "finish 9 runs: 9 failed".
{
  const said = (overnight: { succeeded: number; failed: number; other: number }) =>
    morningBrief({ overnight, needsYou: null, status: null, clock })[0]!.text;
  assert.equal(said({ succeeded: 0, failed: 9, other: 0 }), "All 9 runs failed.");
  assert.equal(said({ succeeded: 0, failed: 1, other: 0 }), "The one run failed.");
  assert.equal(said({ succeeded: 3, failed: 0, other: 0 }), "Loki finished 3 runs.");
}

// A line with no data is never shown.
{
  assert.deepEqual(morningBrief({ overnight: null, needsYou: null, status: null, clock }), []);
  const quiet = morningBrief({
    overnight: { succeeded: 0, failed: 0, other: 0 },
    needsYou: { top: null, total: 0 },
    status: null,
    clock,
  });
  assert.deepEqual(quiet, [], "a night with no runs and nothing waiting says nothing");
  // A healthy machine has no Compute line.
  const healthy = morningBrief({
    overnight: null,
    needsYou: null,
    status: status([machine([])]),
    clock,
  });
  assert.deepEqual(
    healthy.map((l) => l.id),
    ["being-built"],
  );
  // An AI tool that is out, on a machine that needs no care: the Compute
  // line says so, with the run's own words (redesign PRD 7.9).
  const outMachine = {
    ...machine([]),
    aiTools: [
      { id: "codex", name: "Codex", state: "ready" as const, usage: { state: "unknown" as const } },
      {
        id: "claude",
        name: "Claude Code",
        state: "ready" as const,
        usage: {
          state: "out" as const,
          note: "Claude hit a limit 12 min ago — it may still be spent.",
        },
      },
    ],
  };
  const toolOut = morningBrief({
    overnight: null,
    needsYou: null,
    status: status([outMachine]),
    clock,
  });
  const line = toolOut.find((l) => l.id === "machines")!;
  assert.equal(line.text, "Claude Code on g-latitudee7470 is out for now.");
  assert.equal(line.aside, "Claude hit a limit 12 min ago — it may still be spent.");
  assert.equal(line.href, "/compute");
}

// The night: 20:00 the evening before to 08:00, in the reader's zone.
{
  const w = overnightWindow(new Date("2026-12-10T09:30:00Z"), "Europe/Zurich"); // 10:30
  assert.equal(new Date(w.from).toISOString(), "2026-12-09T19:00:00.000Z"); // 20:00 Zurich
  assert.equal(new Date(w.to).toISOString(), "2026-12-10T07:00:00.000Z"); // 08:00 Zurich
  // At 06:00 the night is still going: it ends now.
  const early = overnightWindow(new Date("2026-12-10T05:00:00Z"), "Europe/Zurich");
  assert.equal(new Date(early.to).toISOString(), "2026-12-10T05:00:00.000Z");
  // At 22:00 the new night has begun.
  const late = overnightWindow(new Date("2026-12-10T21:00:00Z"), "Europe/Zurich");
  assert.equal(new Date(late.from).toISOString(), "2026-12-10T19:00:00.000Z");
}

assert.equal(briefGreeting(8), "Good morning");
assert.equal(briefGreeting(14), "Good afternoon");
assert.equal(briefGreeting(21), "Good evening");
console.log("morning-brief: ok");
