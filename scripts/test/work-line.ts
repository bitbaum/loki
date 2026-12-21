/**
 * One sentence for what is running, shared by Inbox, Compute and Activity.
 * Run: npx tsx scripts/test/work-line.ts
 */
import assert from "node:assert/strict";
import { workLine } from "../../src/lib/status/work-line";
import type { Status } from "../../src/lib/status/model";

const empty: Status = {
  machines: [],
  readAt: "2026-12-21T19:00:00.000Z",
  viewer: "owner",
};

assert.equal(workLine(null).text, "The builder has not reported yet.");
assert.equal(workLine(empty).builderOffline, true);
assert.doesNotMatch(workLine(empty).text, /T\d{2}:/, "offline time is a clock, never an ISO stamp");

const censusWorking: Status = {
  machines: [
    {
      channel: "cloud",
      name: "Loki Cloud",
      on: true,
      takesWork: true,
      lastSeen: "2026-12-21T19:00:00.000Z",
      runnerVersion: null,
      power: null,
      load1: null,
      memoryFreeMb: null,
      memoryTotalMb: null,
      cores: null,
      disk: null,
      swap: null,
      gpuMemoryBytes: null,
      software: null,
      census: {
        readAt: 1,
        sessions: [
          {
            tool: "claude",
            id: "s1",
            name: "loki",
            cwd: "/tmp",
            worktree: null,
            state: "working",
            startedAt: 1,
            pid: 1,
            from: "cli",
          },
        ],
      },
      stopped: [],
      warned: [],
      care: [],
      sessions: [],
      aiTools: null,
    },
  ],
  readAt: "2026-12-21T19:00:00.000Z",
  viewer: "owner",
};
assert.match(workLine(censusWorking).text, /loki/);
assert.doesNotMatch(workLine(censusWorking).text, /Nothing is being built/);

console.log("work-line: 5 checks");
