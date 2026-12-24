/**
 * A machine's own identity (PRD compute-continuity R914): two runners on one
 * account are two machines; a runner that sends no id is one legacy machine
 * per channel and keeps working; the runner mints its id once.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetMachineId, machineId } from "../../desktop/src/main/machine-id";
import {
  MACHINE_ID_RE,
  knownMachines,
  mainMachine,
  legacyMachineId,
  machineIdOf,
} from "@/lib/machines/identity";

// What a heartbeat carries is a label, checked for shape and nothing more.
assert.equal(
  machineIdOf("0B7E6F0A-1111-4222-8333-444455556666", "local"),
  "0b7e6f0a-1111-4222-8333-444455556666",
);
for (const bad of [
  undefined,
  null,
  7,
  "",
  "short",
  "has space in it",
  "../../etc/passwd",
  "legacy:cloud",
  "x".repeat(65),
])
  assert.equal(machineIdOf(bad, "local"), "legacy:local", String(bad));
assert.equal(legacyMachineId("cloud"), "legacy:cloud");

// The runner mints once and reads the same id back; a broken file is replaced.
const dir = mkdtempSync(join(tmpdir(), "loki-machine-"));
const file = join(dir, "nested", "machine-id");
const first = machineId(file);
assert.match(first, MACHINE_ID_RE);
forgetMachineId();
assert.equal(machineId(file), first);
assert.equal(readFileSync(file, "utf8").trim(), first);
writeFileSync(file, "not an id!\n");
forgetMachineId();
const second = machineId(file);
assert.notEqual(second, first);
assert.match(second, MACHINE_ID_RE);
forgetMachineId();

// Two laptops and an old runner on one account.
const now = Date.parse("2026-12-16T12:00:00Z");
const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000);
const row = (machineId: string, secondsAgo: number, name: string | null) => ({
  machineId,
  channel: "local",
  name,
  runnerVersion: "0.8.80",
  firstSeenAt: at(86_400),
  lastSeenAt: at(secondsAgo),
  info: { cpus: 8, memTotalMb: 16_000, platform: "linux" },
});
const both = knownMachines(
  [
    row("aaaaaaaa-1", 5000, "old-laptop"),
    row("bbbbbbbb-2", 10, "new-laptop"),
    row("legacy:local", 9000, "old-laptop"),
  ],
  now,
);
// The one on now first; each keeps its own name and readings; the quiet legacy
// row is the same computer before it was updated, and is left out.
assert.deepEqual(
  both.map((m) => [m.name, m.online]),
  [
    ["new-laptop", true],
    ["old-laptop", false],
  ],
);
// An account with one old runner sees it, as before.
const old = knownMachines([row("legacy:local", 10, "g-laptop")], now);
assert.equal(old.length, 1);
assert.equal(old[0]!.legacy, true);
assert.equal(old[0]!.online, true);
// A legacy runner still on beside a new one is a second computer, and is shown.
assert.equal(
  knownMachines([row("aaaaaaaa-1", 10, "a"), row("legacy:local", 10, "b")], now).length,
  2,
);

// A computer with nothing new to say speaks every five minutes: between two
// heartbeats it is on, not off.
assert.equal(knownMachines([row("aaaaaaaa-1", 299, "a")], now)[0]!.online, true);
assert.equal(knownMachines([row("aaaaaaaa-1", 900, "a")], now)[0]!.online, false);

// The full report names no id, only the computer's own name. Two of one name
// are told apart by who spoke last, and the other keeps its own card.
const twins = knownMachines(
  [row("aaaaaaaa-1", 200, "laptop"), row("bbbbbbbb-2", 10, "laptop"), row("cccccccc-3", 5, "desk")],
  now,
);
assert.equal(mainMachine(twins, { hostname: "laptop" })?.id, "bbbbbbbb-2");
assert.equal(mainMachine(twins, { hostname: "desk" })?.id, "cccccccc-3");
assert.equal(mainMachine(twins, { hostname: "someone-else" }), null);
assert.equal(mainMachine(old, { hostname: null })?.id, "legacy:local");

console.log("machine-identity: ok");
