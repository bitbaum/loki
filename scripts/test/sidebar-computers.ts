/**
 * The computers in the sidebar: one row for each of the person's computers,
 * whichever of them sent the last report.
 *
 * Run: npx tsx scripts/test/sidebar-computers.ts
 */
import assert from "node:assert/strict";
import type { MachineStatus, Status } from "../../src/lib/status/model";
import { computersFrom, sidebarComputers } from "../../src/lib/status/sidebar-computers";

const session = (tab: string) => ({ tab, state: "working" }) as MachineStatus["sessions"][number];
const local = (over: Partial<MachineStatus>): MachineStatus =>
  ({
    channel: "local",
    name: "old-laptop",
    on: true,
    takesWork: true,
    lastSeen: new Date().toISOString(),
    sessions: [],
    ...over,
  }) as MachineStatus;
const list = (status: Pick<Status, "machines" | "computers">) =>
  sidebarComputers(status).map((row) => `${row.name}: ${row.line}`);

// One computer with a current Loki Desktop: its report and its row are one.
assert.deepEqual(
  list({
    machines: [local({ computer: "b", name: "new-laptop", sessions: [session("heidi")] })],
    computers: [{ id: "b", name: "New laptop", on: true }],
  }),
  ["New laptop: Working on 1 session"],
);

// An older Loki Desktop names no computer in its report. It used to vanish
// from the sidebar, with what it was working on, once a newer one joined.
const mixed = sidebarComputers({
  machines: [local({ sessions: [session("heidi")] })],
  computers: [{ id: "b", name: "New laptop", on: true }],
});
assert.deepEqual(
  mixed.map((row) => `${row.name}: ${row.line}`),
  ["New laptop: On", "old-laptop: Working on 1 session"],
  "both computers are listed, each with its own line",
);
assert.equal(
  mixed.find((row) => row.name === "old-laptop")?.href,
  "/terminal?source=machine&tab=heidi",
  "and the older one still leads to the session it is working on",
);
assert.equal(new Set(mixed.map((row) => row.key)).size, mixed.length, "every row has its own key");

// A report that names a computer the person no longer has is not shown.
assert.deepEqual(
  list({
    machines: [local({ computer: "gone", name: "sold-laptop" })],
    computers: [{ id: "b", name: "New laptop", on: false }],
  }),
  ["New laptop: Off"],
);

// Nothing but an older Loki Desktop: listed as before.
assert.deepEqual(list({ machines: [local({})], computers: [] }), ["old-laptop: On"]);

// Two local computers, as the machines table has them. The full report is one
// row for the whole local channel, so it is only ever about one of the two.
const now = Date.now();
const row = (machineId: string, name: string, seenMsAgo: number) => ({
  machineId,
  channel: "local",
  name,
  displayName: null,
  firstSeenAt: new Date(now - 86_400_000),
  lastSeenAt: new Date(now - seenMsAgo),
  info: null,
  profile: null,
});
const two = [row("aaaaaaaa-1", "dell-one", 20_000), row("bbbbbbbb-2", "dell-two", 60_000)];
const byTurns = (["aaaaaaaa-1", "bbbbbbbb-2"] as const).map((computer) =>
  sidebarComputers({
    machines: [local({ computer, sessions: [session("heidi")] })],
    computers: computersFrom(two, now),
  }).map((r) => `${r.key} ${r.name}: ${r.line}`),
);
assert.deepEqual(byTurns, [
  ["aaaaaaaa-1 dell-one: Working on 1 session", "bbbbbbbb-2 dell-two: On"],
  ["aaaaaaaa-1 dell-one: On", "bbbbbbbb-2 dell-two: Working on 1 session"],
]);
// No report at all, and one of them quiet for an hour: both are still listed.
assert.deepEqual(
  list({
    machines: [],
    computers: computersFrom([two[0]!, row("bbbbbbbb-2", "dell-two", 3_600_000)], now),
  }),
  ["dell-one: On", "dell-two: Off"],
);
// An older Loki Desktop sends no id. It keeps its line while the newer
// computer is the one that reported, and has one line when it did itself.
const older = [two[0]!, row("legacy:local", "old-laptop", 30_000)];
assert.deepEqual(
  list({ machines: [local({ computer: "aaaaaaaa-1" })], computers: computersFrom(older, now) }),
  ["dell-one: On", "old-laptop: On"],
);
assert.deepEqual(
  list({
    machines: [local({ sessions: [session("heidi")] })],
    computers: computersFrom(older, now),
  }),
  ["dell-one: On", "old-laptop: Working on 1 session"],
);

console.log("sidebar-computers: ok");
