// The top of a PRD (src/lib/prd/at-a-glance.ts, R48 and R50): two sessions on
// two items, one held item and the next one, each with its real state, and the
// plan picker's line. A session that printed nothing for ten minutes is
// Stalled, whatever it last called itself.
// Run: npx tsx scripts/test/prd-at-a-glance.ts
import assert from "node:assert/strict";
import {
  buildingNow,
  buildingState,
  heldNow,
  planLine,
  planName,
} from "../../src/lib/prd/at-a-glance";
import { sessionsFromRuns } from "../../src/lib/prd/sessions";
import type { PrdSession } from "../../src/lib/prd/status";

const now = Date.parse("2026-12-23T12:00:00Z");
const session = (over: Partial<PrdSession>): PrdSession => ({
  itemId: "R1",
  tab: "shop~11111111",
  state: "working",
  heldReason: null,
  aiTool: "Claude Code",
  model: "opus",
  machine: "Loki Cloud",
  lastProgressAt: "2026-12-23T11:58:00Z",
  claimedDone: false,
  ...over,
});
const item = (id: string, status: "in-progress" | "held" | "not-started", s: PrdSession | null) =>
  ({ id, title: `Item ${id}`, status, session: s, reason: `Held: waits for ${id}` }) as Parameters<
    typeof buildingNow
  >[0][number];

const HOUR_AGO = "2026-12-23T11:00:00Z";
assert.equal(buildingState(session({}), now), "working");
assert.equal(buildingState(session({ lastProgressAt: HOUR_AGO }), now), "stalled");
assert.equal(buildingState(session({ state: "idle", lastProgressAt: HOUR_AGO }), now), "stalled");
assert.equal(buildingState(session({ state: "idle", lastProgressAt: null }), now), "open");
assert.equal(buildingState(session({ disconnected: true }), now), "disconnected");

const items = [
  item("R1", "in-progress", session({ lastProgressAt: HOUR_AGO })),
  item("R2", "in-progress", session({ tab: "shop~22222222", aiTool: "Codex", model: null })),
  item("R3", "held", session({ state: "held", heldReason: "the price needs a decision" })),
  item("R4", "held", null),
  item("R5", "not-started", null),
];
const building = buildingNow(items, now);
assert.deepEqual(
  building.map((b) => [b.id, b.state, b.who]),
  [
    ["R2", "working", "Codex · Loki Cloud"],
    ["R1", "stalled", "Claude Code · opus · Loki Cloud"],
  ],
  "every session, the working one first",
);
assert.equal(building[0]!.href, "/terminal?project=shop~22222222", "each opens its own session");
assert.deepEqual(
  heldNow(items).map((h) => [h.id, h.why]),
  [
    ["R3", "the price needs a decision"],
    ["R4", "waits for R4"],
  ],
);

// The builder it runs on is gone: said, for that builder only.
const run = (channel: string) => ({
  adapter: "claude",
  startedAt: new Date(now),
  payload: {
    prdBuild: { slug: "shop", tab: "shop~1", item: "R1" },
    lastProgressAt: "2026-12-23T11:59:00Z",
    ranOn: { channel, hostname: null },
  },
});
const read = sessionsFromRuns([run("cloud"), run("local")], {
  slug: "shop",
  aiToolNames: {},
  machineName: (c) => c,
  machineOnline: (c) => c === "cloud",
  now,
  workingWindowMs: 600_000,
});
assert.deepEqual(
  read.map((s) => Boolean(s.disconnected)),
  [false, true],
);

assert.equal(planName("corner-shop"), "Corner shop");
const plan = { slug: "a", title: null, version: "v5.32", built: 40, verified: 12, total: 138 };
assert.equal(
  planLine({ ...plan, inProgress: 3, held: 0 }),
  "v5.32 · 40 built, 12 verified of 138 · 3 in progress",
);
assert.equal(
  planLine({ ...plan, version: null, total: 0, inProgress: 0, held: 0 }),
  "no items yet",
);
console.log("prd-at-a-glance: ok");
