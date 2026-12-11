// A PRD's change list and whether the build has caught up (lib/prd/changes;
// redesign PRD R5.8). Pure.
import assert from "node:assert/strict";
import {
  buildVersionLine,
  compareVersions,
  parsePrdChanges,
  versionReadByBuild,
} from "../../src/lib/prd/changes";

const file = `# Loki redesign PRD: change list

One line per version, newest first.

- **5.9**, 10 Dec 2026, 23:32: added R5.8, PRD versions tracked while a build runs.
- **5.6**, 10 Dec 2026, 23:25 (saved before 5.7): added R21.1, dated context.
- **5.1**, 10 Dec 2026, 15:00: the version the redesign build started from.
`;
const changes = parsePrdChanges(file);
assert.deepEqual(
  changes.map((c) => [c.version, c.when]),
  [
    ["5.9", "10 Dec 2026, 23:32"],
    ["5.6", "10 Dec 2026, 23:25"],
    ["5.1", "10 Dec 2026, 15:00"],
  ],
);
assert.equal(changes[0]!.text, "added R5.8, PRD versions tracked while a build runs.");
assert.deepEqual(parsePrdChanges("no list here"), []);

assert.ok(compareVersions("5.10", "5.9") > 0, "5.10 is after 5.9");
assert.equal(compareVersions("5.9", "5.9"), 0);
assert.ok(compareVersions("5", "5.1") < 0);

const known = ["5.9", "5.6", "5.1"];
assert.equal(versionReadByBuild("| 10 Dec, 23:40 | **5.9 (23:32)** | picked up … |", known), "5.9");
assert.equal(versionReadByBuild("started from 5.1 (15:00)", known), "5.1");
assert.equal(versionReadByBuild("nothing about versions; R5.9 is an item", ["5.9"]), null);

// Caught up.
assert.deepEqual(
  buildVersionLine({ current: "5.9", changes, statusList: "it has read 5.9 (23:32)" }),
  {
    caughtUp: true,
    text: "The build's own list says it has read version 5.9.",
  },
);
// The PRD moved on: said, with which versions were not read.
const behind = buildVersionLine({ current: "5.9", changes, statusList: "read 5.1 at the start" })!;
assert.equal(behind.caughtUp, false);
assert.equal(
  behind.text,
  "The PRD changed after the build last read it: the build's list says 5.1, the PRD is at 5.9 (not yet read: 5.6, 5.9).",
);
// The list names no version: said as that, not as "caught up".
assert.equal(
  buildVersionLine({ current: "5.9", changes, statusList: "a list with no version" })!.caughtUp,
  false,
);
// Nothing to compare: no line.
assert.equal(buildVersionLine({ current: "5.9", changes, statusList: null }), null);
assert.equal(buildVersionLine({ current: null, changes, statusList: "5.9" }), null);
console.log("prd-changes: ok");
