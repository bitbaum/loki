// What the Terminal says of a computer that is not doing its part
// (lib/terminal-machine-words; redesign PRD 2.1): "off" only when it stopped
// reporting, and always by its own name.
import assert from "node:assert/strict";
import { machineTroubleLine } from "../../src/lib/terminal-machine-words";

const clock = (t: number) => new Date(t).toISOString().slice(11, 16);
const base = { fallbackName: "The computer", clock };
const seen = "2026-12-10T19:42:00.000Z";

// On, and its live connection is down: it is not offline.
assert.equal(
  machineTroubleLine({
    ...base,
    trouble: "offline",
    machine: { name: "g-latitudee7470", on: true, lastSeen: seen },
  }),
  "g-latitudee7470 is on, but its connection to Loki dropped: what you type here does not reach it. It reconnects by itself; if this stays, restart Loki on that machine.",
);
// It stopped reporting: off, and since when.
assert.equal(
  machineTroubleLine({
    ...base,
    trouble: "offline",
    machine: { name: "g-latitudee7470", on: false, lastSeen: seen },
  }),
  "g-latitudee7470 is off. It last reported at 19:42.",
);
// It never reported: not connected, with no time made up.
assert.equal(
  machineTroubleLine({
    ...base,
    trouble: "offline",
    machine: { name: null, on: false, lastSeen: null },
  }),
  "The computer is not connected.",
);
// The status could not be read: nothing is claimed about on or off.
assert.equal(
  machineTroubleLine({ ...base, trouble: "offline", machine: null }),
  "The computer is not connected.",
);
assert.equal(
  machineTroubleLine({
    ...base,
    trouble: "not-answering",
    machine: { name: "g-latitudee7470", on: true, lastSeen: seen },
  }),
  "g-latitudee7470 isn't answering.",
);
for (const trouble of ["offline", "not-answering"] as const) {
  const line = machineTroubleLine({
    ...base,
    trouble,
    machine: { name: "g-latitudee7470", on: true, lastSeen: seen },
  });
  assert.doesNotMatch(line, /your computer|this computer|offline/i);
}
console.log("terminal-machine-words: ok");
