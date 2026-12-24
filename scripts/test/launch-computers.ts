/**
 * New session offers each of a person's computers by name (R915), and an
 * account with one computer sees what it always saw.
 * Run: npx tsx scripts/test/launch-computers.ts
 */
import assert from "node:assert/strict";
import type { MachineRow } from "@/db/schema/machines";
import { withEachComputer } from "@/lib/agents/launch-computers";
import { buildLaunchMachine } from "@/lib/agents/launch-options";
import type { MachineInfo } from "@/lib/machine-info";

const now = Date.parse("2026-12-24T08:00:00Z");
const info = (hostname: string): MachineInfo => ({
  hostname,
  platform: "linux",
  cpus: 8,
  load1: 1,
  memTotalMb: 16384,
  memAvailableMb: 8192,
  gpus: [],
});
const row = (machineId: string, name: string, agoMs: number, channel = "local"): MachineRow => ({
  userId: "u",
  machineId,
  channel,
  name,
  displayName: null,
  note: null,
  profile: null,
  runnerVersion: null,
  info: info(name),
  aiTools: null,
  firstSeenAt: new Date(now - 86_400_000),
  lastSeenAt: new Date(now - agoMs),
});
const local = buildLaunchMachine({
  id: "local",
  snapshot: {
    channel: "local",
    observedAt: new Date(now),
    openTabs: ["shop"],
    machine: info("laptop-a"),
  },
  connected: true,
  allowed: true,
  turnedOn: [],
  now,
});
const cloud = { ...local, id: "cloud" as const, name: "Loki Cloud" };
const more = { turnedOn: [], now };

const one = withEachComputer([cloud, local], [row("aaaaaaaa-1", "laptop-a", 1000)], more);
assert.deepEqual(one, [cloud, local], "one computer: nothing changes");

const two = withEachComputer(
  [cloud, local],
  [
    row("aaaaaaaa-1", "laptop-a", 1000),
    row("bbbbbbbb-2", "laptop-b", 2000),
    row("cccccccc-3", "old-one", 30 * 86_400_000),
    row("dddddddd-4", "server", 10, "cloud"),
    row("legacy:local", "laptop-a", 10),
  ],
  more,
);
assert.deepEqual(
  two.map((m) => [m.id, m.name, m.computer ?? null]),
  [
    ["cloud", "Loki Cloud", null],
    ["local", "laptop-a", "aaaaaaaa-1"],
    ["local", "laptop-b", "bbbbbbbb-2"],
    ["local", "old-one", "cccccccc-3"],
  ],
);
assert.deepEqual(two[1]!.sessions, ["shop"], "the reporting computer keeps its open sessions");
assert.deepEqual(two[2]!.sessions, [], "another computer never claims them");
assert.equal(two[2]!.disabledReason, null);
assert.ok(two[3]!.disabledReason, "one that is off cannot be picked");
console.log("✓ launch-computers");
