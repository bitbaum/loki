/**
 * What New session suggests can start: not a full machine beside a free one,
 * not a computer without the files, not the one of two laptops that is off,
 * not a tool that charges by the use while a plan has room (R908, R916).
 * Run: npx tsx scripts/test/launch-recommend.ts
 */
import assert from "node:assert/strict";
import { buildLaunchMachine } from "@/lib/agents/launch-options";
import type { LaunchMachineView, LaunchProjectView } from "@/lib/agents/launch-options";
import { projectBlockedOn, recommendLaunch } from "@/lib/agents/launch-recommend";
import { pickLaunchTool } from "@/lib/agents/launch-registry";
import type { LaunchToolView } from "@/lib/agents/launch-tool-state";

const tool = (id: string, over: Partial<LaunchToolView> = {}) =>
  ({ id, label: id, startable: true, lastResort: id === "grok", ...over }) as LaunchToolView;
const machine = (over: Partial<LaunchMachineView>) =>
  ({
    id: "cloud",
    name: "Loki Cloud",
    online: true,
    tools: [tool("claude")],
    sessions: [],
    disabledReason: null,
    wait: null,
    ...over,
  }) as LaunchMachineView;
const laptop = (over: Partial<LaunchMachineView> = {}) =>
  machine({ id: "local", name: "laptop", ...over });
const project = (over: Partial<LaunchProjectView> = {}): LaunchProjectView => ({
  name: "shop",
  dir: "/shop",
  agentPref: null,
  openSessions: [],
  ...over,
});
const pick = (
  machines: LaunchMachineView[],
  p: LaunchProjectView = project(),
  preferredChannel: "cloud" | "local" = "cloud",
) => recommendLaunch({ machines, projects: [p], activeProject: p.name, preferredChannel });

const calm = pick([machine({}), laptop()]);
assert.equal(calm.machineId, "cloud", "the machine on screen, when it can start");
assert.equal(calm.why, null, "and then nothing has to be explained");

const full = pick([machine({ wait: "Waiting for a free place: 2 of 2 in use." }), laptop()]);
assert.equal(full.machineId, "local");
assert.equal(full.why, "laptop is suggested. A new session would wait on Loki Cloud.");
assert.equal(
  pick([machine({ wait: "Waiting" }), laptop({ wait: "Waiting" })]).machineId,
  "cloud",
  "both would wait: the one on screen",
);

const noTool = pick([machine({ tools: [tool("claude", { startable: false })] }), laptop()]);
assert.equal(noTool.machineId, "local");
assert.match(noTool.why ?? "", /No AI tool on Loki Cloud can start now/);

const files = project({ onlyOn: "cloud" });
const cloudOnly = pick([machine({ wait: "Waiting" }), laptop()], files, "local");
assert.equal(cloudOnly.machineId, "cloud", "full, but nobody else has the files");
assert.match(cloudOnly.why ?? "", /files are only on Loki Cloud/);
assert.match(projectBlockedOn(files, { id: "local" }) ?? "", /only on Loki Cloud/);
assert.equal(projectBlockedOn(project(), { id: "local" }), null);

const off = laptop({ computer: "a", name: "old", online: false, disabledReason: "last seen" });
const on = laptop({ computer: "b", name: "new" });
assert.equal(pick([off, on], project(), "local").computer, "b", "the laptop that is on");
assert.equal(
  pick([laptop({ computer: "a" }), on], project({ computer: "b" }), "local").computer,
  "b",
  "the computer the project's work is set to run on",
);
assert.equal(
  pick([machine({}), laptop()], project({ computer: "b" })).machineId,
  "local",
  "with one computer, that is the one",
);
assert.equal(pick([off]).machineId, null, "nothing can start, nothing is suggested");

assert.equal(
  pickLaunchTool([tool("claude", { left: 0.1 }), tool("codex", { left: 0.8 })], null),
  "claude",
  "the first ready engine in the default order",
);
assert.equal(pickLaunchTool([tool("claude", { left: 0.1 }), tool("codex")], "claude"), "claude");
assert.equal(
  pickLaunchTool([tool("claude", { billed: true }), tool("codex", { left: 0.2 })], null),
  "codex",
  "a plan before a key that charges",
);

const now = Date.parse("2026-12-24T08:00:00Z");
const built = (hold: { reason: "low-memory"; detail: string } | null, connected = true) =>
  buildLaunchMachine({
    id: "cloud",
    snapshot: {
      channel: "cloud",
      observedAt: new Date(now),
      machine: { hostname: "box", newSessionHold: hold },
    },
    connected,
    allowed: true,
    turnedOn: [],
    now,
  }).wait;
assert.match(built({ reason: "low-memory", detail: "1.2 GiB available" }) ?? "", /free up memory/);
assert.equal(built(null), null);
assert.equal(built({ reason: "low-memory", detail: "x" }, false), null, "off is said, not waiting");
console.log("✓ launch-recommend");
