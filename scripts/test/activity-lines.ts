// Activity's lines (redesign PRD 6.6, R13): every line names the AI tool and
// the machine, and repeated failures collapse. Pure.
import assert from "node:assert/strict";
import {
  buildActivityEvents,
  collapseRepeats,
  eventWhere,
  type RunSource,
} from "../../src/lib/activity-events";
import { systemLines } from "../../src/lib/activity-system-lines";

const now = Date.parse("2026-12-10T21:00:00Z");
const run = (over: Partial<RunSource> & { id: string }): RunSource => ({
  projectKey: "loki",
  adapter: "claude",
  intent: "custom",
  state: "error",
  outcome: "timeout",
  summary: null,
  payload: null,
  startedAt: new Date(now - 3_600_000),
  finishedAt: new Date(now - 3_000_000),
  ...over,
});
const names = { cloud: "Loki Cloud", local: "Computer" };

const events = buildActivityEvents({
  prompts: [],
  nowMs: now,
  runs: [
    run({ id: "a", payload: { ranOn: { channel: "local", hostname: "g-latitudee7470" } } }),
    run({ id: "b", payload: { ranOn: { channel: "cloud", hostname: "bitbaum" } } }),
    run({ id: "c", payload: { oneOffChannel: "cloud" } }),
    run({ id: "d", payload: { error: "boom" } }),
  ],
});
const where = Object.fromEntries(events.map((e) => [e.runId, eventWhere(e, names)]));
// The machine by its own name; the cloud is Loki Cloud whatever the host is called.
assert.equal(where.a, "Claude · g-latitudee7470");
assert.equal(where.b, "Claude · Loki Cloud");
assert.equal(where.c, "Claude · Loki Cloud");
// A run from before the machine was recorded names only the tool: nothing is
// filled in, and "machine not recorded" is not repeated on every row.
assert.equal(where.d, "Claude");
for (const line of Object.values(where)) assert.doesNotMatch(line, /your computer|this computer/i);

// Repeats: failures of one project with the same cause, next to each other.
const failed = (id: string, projectKey: string, error: string) => ({
  ...events[0]!,
  id,
  projectKey,
  status: "negative" as const,
  outcome: "timeout" as const,
  error,
});
const ok = { ...events[0]!, id: "ok", status: "positive" as const, outcome: "success" as const };
const collapsed = collapseRepeats(
  [
    failed("1", "botsmann", "ran out of time"),
    failed("2", "botsmann", "ran out of time"),
    failed("3", "botsmann", "ran out of time"),
    failed("4", "loki", "ran out of time"),
    ok,
    ok,
    failed("5", "botsmann", "ran out of time"),
    failed("6", "botsmann", "the folder is missing"),
  ],
  (e) => e.error ?? "",
);
assert.deepEqual(
  collapsed.map((e) => [e.id, e.repeats ?? 1]),
  [
    ["1", 3], // three of one cause: one line, the newest, ×3
    ["4", 1], // another project
    ["ok", 1], // things that worked are never folded
    ["ok", 1],
    ["5", 1], // not next to the first three: its own line
    ["6", 1], // another cause
  ],
);

// New session starts: held, started, cancelled and refused each get a line (R33).
{
  const start = {
    tab: "loki~1a2b3c4d",
    title: "Loki · Fix the bell",
    askedAt: new Date(now - 600_000),
    heldAt: null,
    heldLine: null,
    endedAt: new Date(now - 60_000),
    ok: true,
    cancelled: false,
    error: null,
  };
  const texts = systemLines({
    sinceMs: now - 3_600_000,
    watchdog: [],
    machines: [],
    launches: [
      { ...start, id: "1", heldAt: new Date(now - 500_000), heldLine: "No memory is free." },
      { ...start, id: "2", ok: false, cancelled: true, error: "Cancelled: x" },
      { ...start, id: "3", ok: false, error: "The folder is gone." },
      { ...start, id: "4", endedAt: null },
      { ...start, id: "5", endedAt: new Date(now - 7_200_000) },
    ],
  }).map((l) => l.text);
  assert.deepEqual(texts.sort(), [
    "“Loki · Fix the bell” could not start: The folder is gone.",
    "“Loki · Fix the bell” had to wait. No memory is free.",
    "“Loki · Fix the bell” started.",
    "“Loki · Fix the bell” was cancelled before it started.",
  ]);
}

// What Loki did by itself: the watchdog's actions and a machine stopping a session.
{
  const at = (minAgo: number) => new Date(now - minAgo * 60_000);
  const lines = systemLines({
    sinceMs: now - 24 * 3_600_000,
    watchdog: [
      {
        id: "e1",
        at: at(50),
        action: "planned",
        text: "R12: The AI tool exited without writing its handoff. Resuming on Claude on Loki Cloud in 1 min (try 1 of 3).",
      },
      {
        id: "e2",
        at: at(45),
        action: "resumed",
        text: "R12: resumed on Claude on Loki Cloud (try 1).",
      },
      {
        id: "e3",
        at: at(5),
        action: "paused",
        text: "R12: paused, nothing allowed can continue. Next try 2026-12-10T21:30:00.000Z.",
      },
      { id: "old", at: at(3 * 24 * 60), action: "resumed", text: "long ago" },
    ],
    machines: [
      {
        name: "Loki Cloud",
        stopped: [{ tab: "loki~3e3e35b2", why: "not-answering", at: at(63).toISOString() }],
      },
    ],
  });
  assert.deepEqual(
    lines.map((l) => [l.kind, l.tone]),
    [
      ["watchdog", "warning"], // the pause, newest
      ["watchdog", "neutral"],
      ["watchdog", "neutral"],
      ["machine_stop", "warning"],
    ],
  );
  assert.equal(
    lines[3]!.text,
    "Loki Cloud: Stopped by Loki: it had stopped answering (Loki). Its work is kept; Resume opens it in the same folder.",
  );
  assert.equal(lines[3]!.href, "/terminal?tab=loki~3e3e35b2");
  assert.ok(!lines.some((l) => l.text === "long ago"), "outside the window is not listed");
}

// Work that went on elsewhere, and a cleanup (R13).
{
  const at = new Date(now - 60_000);
  const move = { id: "m", tab: "corner-shop~1a2b3c4d", at, tool: "Codex" };
  const lines = systemLines({
    sinceMs: now - 3_600_000,
    watchdog: [],
    machines: [],
    moves: [
      { ...move, fromTool: null, from: "my-laptop", to: "Loki Cloud" },
      { ...move, id: "n", fromTool: "Claude", from: null, to: "Loki Cloud" },
      { ...move, id: "old", at: new Date(now - 7_200_000), fromTool: null, from: null, to: null },
    ],
  });
  assert.equal(lines.length, 2, "outside the window is not listed");
  assert.ok(lines.every((l) => l.kind === "machine_move"));
  assert.match(lines[0]!.text, /: moved from my-laptop to Loki Cloud; Codex goes on with it\.$/);
  assert.match(lines[1]!.text, /: Codex goes on with it on Loki Cloud, after Claude\.$/);
  for (const l of lines) assert.doesNotMatch(l.text, /~|1a2b3c4d/);

  const [cleaned] = systemLines({
    sinceMs: now - 3_600_000,
    watchdog: [],
    machines: [
      {
        name: "my-laptop",
        stopped: [],
        lastCleanup: { at: at.toISOString(), removed: 3, left: 0, freedBytes: 5e9 },
      },
    ],
  });
  assert.equal(cleaned!.kind, "machine_cleanup");
  assert.match(cleaned!.text, /^my-laptop: /);
  // A refusal nobody has words for sends the person to the session.
  const [refused] = systemLines({
    sinceMs: now - 3_600_000,
    watchdog: [],
    machines: [],
    launches: [
      {
        id: "x",
        tab: "loki",
        title: "Loki",
        askedAt: at,
        heldAt: null,
        heldLine: null,
        endedAt: at,
        ok: false,
        cancelled: false,
        error: null,
      },
    ],
  });
  assert.equal(refused!.text, "“Loki” could not start. Open it to see why.");
}
console.log("activity-lines: ok");
