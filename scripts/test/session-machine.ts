// A message names the machine its session is on. A name open on two machines
// is asked about, never guessed.
import assert from "node:assert/strict";
import {
  WHICH_MACHINE_CODE,
  machinesWithTab,
  sessionMachine,
  whichMachineBody,
} from "../../src/lib/session-machine";

const now = Date.now();
const fresh = new Date(now - 5_000);
const report = (channel: string, openTabs: string[], observedAt: Date | null = fresh) => ({
  channel,
  observedAt,
  openTabs,
});

const both = machinesWithTab(
  "Loki",
  [report("cloud", ["loki", "Heidi"]), report("local", ["LOKI"])],
  now,
);
assert.deepEqual(both.sort(), ["cloud", "local"], "the same name, whatever its capitals");
assert.deepEqual(
  machinesWithTab("Loki", [report("cloud", ["loki"], new Date(now - 60 * 60_000))], now),
  [],
  "a report from an hour ago says nothing about now",
);
assert.deepEqual(machinesWithTab("Loki", [report("attic", ["Loki"])], now), []);

assert.deepEqual(sessionMachine({ open: both }), { kind: "which", channels: both });
assert.deepEqual(
  sessionMachine({ asked: "local", chosen: "cloud", open: both }),
  { kind: "on", channel: "local" },
  "the caller's word goes first",
);
assert.deepEqual(
  sessionMachine({ chosen: "cloud", open: both }),
  { kind: "on", channel: "cloud" },
  "then what the project is set to",
);
assert.deepEqual(
  sessionMachine({ open: ["local"] }),
  { kind: "on", channel: "local" },
  "one place is no question",
);
assert.deepEqual(sessionMachine({ open: [] }), { kind: "unknown" });

const body = whichMachineBody("Loki", ["cloud", "local"], { cloud: "Loki Cloud", local: "zen" });
assert.equal(body.code, WHICH_MACHINE_CODE);
assert.match(body.error, /open on Loki Cloud and on zen/);
assert.match(body.nextStep, /"cloud" for Loki Cloud, or "local" for zen/);
const unnamed = whichMachineBody("Loki", ["cloud", "local"], {
  cloud: "Loki Cloud",
  local: "Computer",
});
assert.match(unnamed.error, /and on a computer\./, "a computer with no name reads as one");
console.log("session-machine: ok");
