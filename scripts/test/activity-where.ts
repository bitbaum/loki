// Activity's filters by AI tool and by machine (lib/activity-events;
// redesign PRD 6.6, item R13). Pure.
import assert from "node:assert/strict";
import {
  MACHINE_NOT_RECORDED,
  buildActivityEvents,
  filterByWhere,
  whereOptions,
  type RunSource,
} from "../../src/lib/activity-events";
import { activityHref } from "../../src/components/activity/activity-shared";

const now = Date.parse("2026-12-11T02:00:00Z");
const run = (over: Partial<RunSource> & { id: string }): RunSource => ({
  projectKey: "loki",
  adapter: "claude",
  intent: "custom",
  state: "done",
  outcome: "success",
  summary: null,
  payload: null,
  startedAt: new Date(now - 3_600_000),
  finishedAt: new Date(now - 3_000_000),
  ...over,
});
const names = { cloud: "Loki Cloud", local: "Computer" };
const laptop = { ranOn: { channel: "local", hostname: "g-latitudee7470" } };
const cloud = { ranOn: { channel: "cloud", hostname: "bitbaum" } };
const events = buildActivityEvents({
  prompts: [],
  nowMs: now,
  runs: [
    run({ id: "a", payload: laptop }),
    run({ id: "b", payload: laptop }),
    run({ id: "c", payload: cloud }),
    run({ id: "d", adapter: "codex", payload: cloud }),
    // From before the machine was recorded.
    run({ id: "e", adapter: "codex" }),
  ],
});
const claude = events.find((e) => e.runId === "a")!.agentLabel;
const codex = events.find((e) => e.runId === "d")!.agentLabel;

// ── What the menus offer: what the window names, most first ─────────────────
const options = whereOptions(events, names);
assert.deepEqual(
  options.tools.map((o) => [o.value, o.count]),
  [
    [claude, 3],
    [codex, 2],
  ],
);
assert.deepEqual(
  options.machines.map((o) => [o.label, o.count]),
  [
    ["g-latitudee7470", 2],
    // The cloud is Loki Cloud whatever its host is called.
    ["Loki Cloud", 2],
    // Offered as what it is, last, never folded into a machine.
    ["Machine not recorded", 1],
  ],
);

// ── The filter ───────────────────────────────────────────────────────────────
const ids = (where: { tool: string | null; machine: string | null }) =>
  filterByWhere(events, where, names)
    .map((e) => e.runId)
    .sort();
assert.deepEqual(ids({ tool: null, machine: null }), ["a", "b", "c", "d", "e"]);
assert.deepEqual(ids({ tool: codex, machine: null }), ["d", "e"]);
assert.deepEqual(ids({ tool: null, machine: "Loki Cloud" }), ["c", "d"]);
assert.deepEqual(ids({ tool: claude, machine: "Loki Cloud" }), ["c"]);
assert.deepEqual(ids({ tool: null, machine: MACHINE_NOT_RECORDED }), ["e"]);
// A name that matches nothing shows nothing; it is not ignored.
assert.deepEqual(ids({ tool: "No such tool", machine: null }), []);
assert.deepEqual(
  ids({ tool: null, machine: "bitbaum" }),
  [],
  "the cloud is not found by its host's name",
);

// ── The address keeps the choice ────────────────────────────────────────────
assert.equal(activityHref({}), "/activity");
assert.equal(
  activityHref({ window: "week", filter: "attention", tool: "Claude Code", machine: "Loki Cloud" }),
  "/activity?window=week&status=attention&tool=Claude+Code&machine=Loki+Cloud",
);
assert.equal(activityHref({ tool: null, machine: null }), "/activity");
console.log("activity-where: ok");
