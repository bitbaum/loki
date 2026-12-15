// Where each kind of job would go on the account's real machines
// (lib/compute/advice; docs/architecture/compute-many-machines.md, phase 0).
// Pure: the status model in, sentences out.
import assert from "node:assert/strict";
import { advisePlacement, ADVISED_KINDS } from "../../src/lib/compute/advice";
import type { MachineStatus } from "../../src/lib/status/model";

const now = Date.parse("2026-12-15T10:00:00Z");
const machine = (channel: string, name: string, over: Partial<MachineStatus> = {}): MachineStatus =>
  ({
    channel,
    name,
    on: true,
    takesWork: true,
    lastSeen: new Date(now - 20_000).toISOString(),
    runnerVersion: "0.8.80",
    power: "ac",
    load1: 1,
    memoryFreeMb: 8 * 1024,
    memoryTotalMb: 16 * 1024,
    cores: 8,
    disk: { totalBytes: 200 * 1024 ** 3, freeBytes: 100 * 1024 ** 3 },
    swap: { totalBytes: 0, usedBytes: 0 },
    gpuMemoryBytes: 0,
    software: null,
    census: null,
    stopped: [],
    care: [],
    sessions: [],
    aiTools: null,
    ...over,
  }) as MachineStatus;

// ── One answer per kind, in the shown order, and never a silent gap ─────────
{
  const advice = advisePlacement([], now);
  assert.deepEqual(
    advice.map((a) => a.kind),
    [...ADVISED_KINDS],
  );
  for (const a of advice) {
    assert.equal(a.machineId, null);
    assert.equal(a.sentence, "Waiting for a machine: none is connected.");
  }
}

// ── A machine that reported no software is passed over, and says so ─────────
{
  const [session] = advisePlacement([machine("local", "thinkpad")], now);
  assert.equal(session!.kind, "coding-session");
  assert.equal(session!.machineId, null, "not reported is never read as installed");
  assert.match(session!.passedOver[0]!.reason, /did not report its software/);
}

// ── A hidden machine takes part, and its figures stay out of the words ──────
{
  const full = machine("cloud", "Loki Cloud", { memoryFreeMb: 100 });
  const open = advisePlacement([full], now)[1]!;
  assert.match(open.sentence, /of memory free/, "the owner reads the figure");
  const hidden = advisePlacement([full], now, { hidden: new Set(["cloud"]) })[1]!;
  assert.equal(hidden.machineId, null);
  assert.doesNotMatch(hidden.sentence, /GB|MB|cores|load/, "no reading of a hidden machine");
  assert.match(hidden.sentence, /Not Loki Cloud: it cannot take this job right now\./);
}

// ── An AI model job waits when no machine has a GPU ─────────────────────────
{
  const advice = advisePlacement([machine("local", "thinkpad")], now);
  const model = advice.find((a) => a.kind === "ai-model")!;
  assert.equal(model.machineId, null);
  assert.match(model.sentence, /it has no GPU/);
}

console.log("compute-advice: ok");
