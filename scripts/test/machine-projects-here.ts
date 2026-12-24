// Which projects work on a computer, seen from the computer (R12, R915).
// Run: npx tsx scripts/test/machine-projects-here.ts
import assert from "node:assert/strict";
import { projectsOn } from "../../src/lib/machines/projects-here";

const p = (
  id: string,
  builderPref: string | null,
  machinePref: string | null,
  isActive = true,
) => ({
  id,
  name: id,
  builderPref,
  machinePref,
  isActive,
});
const { here, elsewhere } = projectsOn(
  [
    p("shop", "local", "aaaaaaaa-1"),
    p("blog", "local", "bbbbbbbb-2"),
    p("app", "cloud", "aaaaaaaa-1"),
    p("any", "local", null),
    p("old", "local", "aaaaaaaa-1", false),
  ],
  "aaaaaaaa-1",
);
assert.deepEqual(
  here.map((x) => x.id),
  ["shop"],
  "sent to Loki Cloud since, or put away: not here",
);
assert.deepEqual(
  elsewhere.map((x) => x.id),
  ["any", "app", "blog"],
);
console.log("machine-projects-here: ok");
