// Who is building a project now, on its row (lib/project-working-session;
// redesign PRD 6.4, R9). Pure.
import assert from "node:assert/strict";
import { DEFAULT_MACHINE_NAMES } from "../../src/lib/machine-name";
import { buildingNowLine, workingSessions } from "../../src/lib/project-working-session";

const names = { aiTools: { claude: "Claude Code", grok: "Grok" }, machines: DEFAULT_MACHINE_NAMES };
const at = (min: number) => new Date(Date.parse("2026-12-11T02:00:00Z") + min * 60_000);
const run = (over: Record<string, unknown>) => ({
  projectId: "p1",
  adapter: "claude",
  startedAt: at(0),
  finishedAt: null,
  payload: null,
  ...over,
});

const sessions = workingSessions(
  [
    run({ payload: { ranOn: { channel: "local", hostname: "g-latitudee7470" } } }),
    // A newer open run on the same project wins.
    run({
      adapter: "grok",
      startedAt: at(5),
      payload: { ranOn: { channel: "cloud", hostname: "bitbaum" } },
    }),
    // A finished run is not someone building now.
    run({ projectId: "p2", finishedAt: at(3) }),
    // A run from before the machine was recorded: the AI tool only.
    run({ projectId: "p3" }),
    // An AI tool with no known name, and a run on no project.
    run({ projectId: "p4", adapter: "hermes-x" }),
    run({ projectId: null }),
  ] as never,
  names,
);
assert.deepEqual(sessions, {
  p1: { aiTool: "Grok", machine: "Loki Cloud" }, // the cloud is Loki Cloud whatever its host is called
  p3: { aiTool: "Claude Code", machine: null },
  p4: { aiTool: null, machine: null },
});

// The row's line says only what is known.
assert.equal(buildingNowLine(sessions.p1), "Building now · Grok · Loki Cloud");
assert.equal(buildingNowLine(sessions.p3), "Building now · Claude Code");
assert.equal(buildingNowLine(sessions.p4), "Building now");
assert.equal(buildingNowLine(null), "Building now");
assert.equal(
  buildingNowLine({ aiTool: "Claude Code", machine: "g-latitudee7470" }),
  "Building now · Claude Code · g-latitudee7470",
);
console.log("project-working-session: ok");
