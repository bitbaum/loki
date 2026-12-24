/**
 * Compute's first lines (R75) and what is offered when capacity is low (R89).
 *
 * Run: npx tsx scripts/test/compute-capacity.ts
 */
import assert from "node:assert/strict";
import { capacitySummary, type CapacityExtras } from "@/lib/compute/capacity";
import { serverCount } from "@/lib/compute/server-count";
import { ollamaModels, sanitizeSoftware } from "@/lib/machines/software";
import type { LaunchMachineView } from "@/lib/agents/launch-options";
import type { LaunchToolState, LaunchToolView } from "@/lib/agents/launch-tool-state";

const tool = (
  id: string,
  state: LaunchToolState,
  resetAt: string | null = null,
  left: number | null = null,
) =>
  ({
    id,
    label: id,
    state,
    startable: state === "ready",
    lastResort: id === "grok",
    resetAt,
    left,
  }) as LaunchToolView;
const machine = (
  id: "cloud" | "local",
  name: string,
  tools: LaunchToolView[],
  online = true,
  wait: string | null = null,
) =>
  ({
    wait,
    id,
    name,
    online,
    tools,
    sessions: [],
    disabledReason: online ? null : "off",
  }) as unknown as LaunchMachineView;
const extras = (id: "cloud" | "local", over: Partial<CapacityExtras> = {}): CapacityExtras => ({
  id,
  gpus: [],
  ollama: null,
  ...over,
});

const back = "2026-12-24T06:00:00Z";
const full = machine(
  "cloud",
  "Loki Cloud",
  [
    tool("codex", "ready", null, 0.12),
    tool("claude", "out_of_limit", back),
    tool("grok", "turned_off"),
  ],
  true,
  "Waiting for a free place: 2 of 2 in use.",
);
const low = capacitySummary({
  machines: [
    full,
    machine("local", "laptop", [tool("codex", "ready"), tool("cursor", "not_signed_in")]),
  ],
  extras: [extras("cloud"), extras("local", { gpus: ["RTX"], ollama: { models: ["qwen3:8b"] } })],
  timeZone: "Europe/Zurich",
});
assert.deepEqual(low.works, [{ tool: "codex", where: ["Loki Cloud", "laptop"], left: 0.12 }]);
assert.deepEqual(low.off, ["grok"], "a tool the person did not allow is shown as off");
assert.equal(low.out[0]?.tool, "claude");
assert.match(low.out[0]!.until ?? "", /24 Dec.*07:00/);
assert.match(low.next, /codex on laptop and starts at once/, "not the one that is full");
assert.match(
  capacitySummary({ machines: [full], extras: [extras("cloud")] }).next,
  /codex on Loki Cloud\. Waiting for a free place: 2 of 2 in use\./,
);
assert.deepEqual(low.local, [{ machine: "laptop", models: ["qwen3:8b"] }]);
const offered = low.advice.map((a) => a.label);
assert.deepEqual(offered, [
  "Sign in",
  "Use a local model",
  "Add a key",
  "Open Tlonix",
  "Open OrangeCat",
]);

const plenty = capacitySummary({
  machines: [machine("cloud", "Loki Cloud", [tool("codex", "ready"), tool("claude", "ready")])],
  extras: [extras("cloud")],
});
assert.deepEqual(plenty.advice, [], "nothing is offered while there is enough");
assert.match(plenty.next, /starts at once/);

const onlyGrok = capacitySummary({
  machines: [machine("cloud", "Loki Cloud", [tool("grok", "ready")])],
  extras: [extras("cloud")],
});
assert.match(onlyGrok.next, /No AI tool can take a job/, "Grok never gets a job by itself");
assert.ok(onlyGrok.advice.length > 0);
assert.match(
  capacitySummary({ machines: [machine("cloud", "x", [], false)], extras: [] }).next,
  /No machine is online/,
);

const list = [{ usedByLoki: true }, { usedByLoki: false }];
assert.equal(serverCount({ loki: {}, servers: { connected: true, ok: true, list } }), 2);
assert.equal(serverCount({ loki: null, servers: { connected: true, ok: true, list } }), 2);
assert.equal(serverCount({ loki: {}, servers: { connected: false } }), 1);

const names = ollamaModels("NAME ID SIZE\nqwen3:8b  abc 5 GB\nllama3.2:latest def 2 GB\n");
assert.deepEqual(names, ["qwen3:8b", "llama3.2:latest"]);
const sent = sanitizeSoftware({
  readAt: 1,
  tools: [{ id: "ollama", installed: true, version: "0.9.0", models: [...names, "<b>"] }],
});
assert.deepEqual(sent?.tools[0]?.models, names);
console.log("compute-capacity: ok");
