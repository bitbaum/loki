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
// A run from before the machine was recorded says so: nothing is filled in.
assert.equal(where.d, "Claude · machine not recorded");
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
    "Loki Cloud: Stopped by Loki: it had stopped answering (loki~3e3e35b2). Its work is kept; Resume opens it in the same folder.",
  );
  assert.equal(lines[3]!.href, "/terminal?tab=loki~3e3e35b2");
  assert.ok(!lines.some((l) => l.text === "long ago"), "outside the window is not listed");
}
console.log("activity-lines: ok");
