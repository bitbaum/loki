// Which machine a job goes to, and why (lib/compute/placement; redesign PRD
// 7.11, items R12.5 and R12.7). Pure: the PRD's acceptance lines, and its
// example of 11 Dec 02:00.
import assert from "node:assert/strict";
import { placeJob, sizeClassOf, type MachineProfile } from "../../src/lib/compute/placement";
import { needsFor } from "../../src/config/job-needs";

const GB = 1024 ** 3;
const now = Date.parse("2026-12-11T01:00:00Z");
const machine = (name: string, over: Partial<MachineProfile> = {}): MachineProfile => ({
  id: name,
  name,
  tier: "own",
  cloud: false,
  heartbeatAt: now - 20_000,
  heartbeatIntervalMs: 30_000,
  alwaysOn: true,
  chip: "x86",
  cores: 8,
  load1: 1,
  memoryTotalBytes: 16 * GB,
  memoryFreeBytes: 8 * GB,
  diskTotalBytes: 200 * GB,
  diskFreeBytes: 100 * GB,
  swapTotalBytes: 0,
  swapUsedBytes: 0,
  gpuMemoryBytes: 0,
  ownerUsing: false,
  software: { git: true, node: true, pnpm: true, "claude-code": true },
  installs: "none",
  allows: null,
  secretsAllowed: true,
  powerScore: null,
  pricePerHour: null,
  freeSlots: null,
  ...over,
});
const small = machine("nuremberg", {
  cores: 2,
  memoryTotalBytes: 3 * GB,
  memoryFreeBytes: 2.8 * GB,
});
const big = machine("falkenstein");

// ── Size comes from what a machine reports, not its name ────────────────────
assert.equal(sizeClassOf(small), "small");
assert.equal(sizeClassOf(big), "large");
assert.equal(sizeClassOf(machine("laptop", { cores: 4, memoryTotalBytes: 31 * GB })), "medium");
assert.equal(sizeClassOf(machine("x", { cores: null })), null);

// ── A big build is never placed below its size class, however idle ──────────
{
  const p = placeJob(needsFor("build"), [machine("nuremberg", { ...small, load1: 0 })], now);
  assert.equal(p.chosen, null);
  assert.match(
    p.sentence,
    /^Waiting for a machine with room\. Not nuremberg: it is too small for this job \(2 cores, 3\.0 GB of memory\)\.$/,
  );
}
// ── A small check can be placed on a small idle machine ─────────────────────
assert.equal(placeJob(needsFor("small-check"), [small], now).chosen?.name, "nuremberg");

// ── A GPU job goes only to a machine with a fitting GPU ─────────────────────
{
  const needs = needsFor("ai-model", { gpuMemoryBytes: 12 * GB });
  const p = placeJob(
    needs,
    [
      big,
      machine("gpu-8", { gpuMemoryBytes: 8 * GB }),
      machine("gpu-24", { gpuMemoryBytes: 24 * GB }),
      machine("silent", { gpuMemoryBytes: null }),
    ],
    now,
  );
  assert.equal(p.chosen?.name, "gpu-24");
  assert.deepEqual(
    p.dropped.map((d) => d.reason),
    [
      "it has no GPU",
      "the job needs 12 GB of GPU memory and it has 8.0 GB",
      // Not reported is not "none", and not "enough".
      "it did not report whether it has a GPU",
    ],
  );
}

// ── Measured power outranks core count ──────────────────────────────────────
{
  const old = machine("old-many-cores", { cores: 16, memoryTotalBytes: 32 * GB, powerScore: 40 });
  const fresh = machine("new-few-cores", { cores: 6, powerScore: 90 });
  const p = placeJob(needsFor("build"), [old, fresh], now);
  assert.equal(p.chosen?.name, "new-few-cores");
  assert.match(p.chosen!.why, /by measured power and load/);
  // With one of them not measured, power is not compared at all, and it says so.
  const q = placeJob(needsFor("build"), [old, { ...fresh, powerScore: null }], now);
  assert.equal(q.chosen?.name, "old-many-cores");
  assert.match(q.chosen!.why, /power not measured on all of them/);
}

// ── Own before shared before rented, whatever their speed ───────────────────
{
  const p = placeJob(
    needsFor("build"),
    [
      machine("rented-fast", {
        tier: "rented",
        cores: 32,
        memoryTotalBytes: 64 * GB,
        allows: ["build"],
        pricePerHour: 0.4,
      }),
      machine("friend", { tier: "shared", cores: 16, allows: ["build"] }),
      machine("mine", { cores: 4 }),
    ],
    now,
  );
  assert.equal(p.chosen?.name, "mine");
  // Another person's machine takes a kind only when its owner allows that kind.
  const q = placeJob(needsFor("build"), [machine("friend", { tier: "shared" })], now);
  assert.equal(q.dropped[0]!.reason, "its owner does not allow this kind of job there");
  // And never while its owner is at it.
  const r = placeJob(
    needsFor("build"),
    [machine("friend", { tier: "shared", allows: ["build"], ownerUsing: true })],
    now,
  );
  assert.equal(r.dropped[0]!.reason, "its owner is using it");
}

// ── Software: a missing tool that may not be installed drops the machine ────
{
  const needs = needsFor("coding-session", { software: ["claude-code"] });
  const bare = { git: true, "claude-code": false };
  const p = placeJob(needs, [machine("bare", { software: bare })], now);
  assert.equal(
    p.dropped[0]!.reason,
    "claude-code is not installed there and no software may be added",
  );
  // The default when the owner set no rule (PRD 5.13): the software comes
  // with the job and is removed afterwards. Placed, and the placement says so.
  const q = placeJob(needs, [machine("bare", { software: bare, installs: null })], now);
  assert.equal(q.chosen?.name, "bare");
  assert.deepEqual(q.chosen!.notes, [
    "claude-code will be brought with the job and removed afterwards",
  ]);
  assert.deepEqual(
    placeJob(needs, [machine("bare", { software: bare, installs: "cached" })], now).chosen!.notes,
    ["claude-code will be brought with the job and kept for next time"],
  );
  assert.deepEqual(
    placeJob(needs, [machine("bare", { software: bare, installs: "machine" })], now).chosen!.notes,
    ["claude-code will be installed on it first"],
  );
  // A tool the machine did not look for is "not reported", not "not installed".
  const u = placeJob(
    needs,
    [machine("partial", { software: { git: true }, installs: "machine" })],
    now,
  );
  assert.equal(u.dropped[0]!.reason, "it did not report whether claude-code is installed");
  // A machine that sent no list is not assumed to have anything.
  const r = placeJob(needs, [machine("silent", { software: null, installs: "machine" })], now);
  assert.equal(r.dropped[0]!.reason, "it did not report its software");
}

// ── Not reported is never zero, and never "enough" ──────────────────────────
for (const [over, reason] of [
  [{ memoryFreeBytes: null }, "it did not report its free memory"],
  [{ diskFreeBytes: null }, "it did not report its disk"],
  [{ load1: null }, "it did not report its load"],
  [{ heartbeatAt: null }, "it has never reported"],
  [{ heartbeatAt: now - 10 * 60_000 }, "it has not reported since 00:50"],
] as Array<[Partial<MachineProfile>, string]>) {
  assert.equal(placeJob(needsFor("build"), [machine("m", over)], now).dropped[0]!.reason, reason);
}
// Secrets go only where they are allowed; a full cap takes nothing.
assert.equal(
  placeJob(needsFor("deploy"), [machine("m", { secretsAllowed: false })], now).dropped[0]!.reason,
  "the job carries secrets and they may not be sent there",
);
assert.equal(
  placeJob(needsFor("build"), [machine("m", { freeSlots: 0 })], now).dropped[0]!.reason,
  "it has no free slot",
);
assert.equal(
  placeJob(needsFor("build"), [], now).sentence,
  "Waiting for a machine: none is connected.",
);

// ── The PRD's example, 11 Dec 02:00: a coding session ───────────────────────
{
  const needs = needsFor("coding-session", { software: ["claude-code"] });
  const laptop = machine("g-latitudee7470", {
    cores: 4,
    load1: 16,
    memoryTotalBytes: 31 * GB,
    memoryFreeBytes: 12 * GB,
    diskTotalBytes: 500 * GB,
    diskFreeBytes: 17 * GB, // 96.6% full
    alwaysOn: false,
  });
  const nuremberg = machine("nuremberg", {
    ...small,
    software: { git: true, "claude-code": false },
  });
  const falkenstein = (diskFree: number, swapUsed: number) =>
    machine("Loki Cloud", {
      cloud: true,
      memoryTotalBytes: 15 * GB,
      memoryFreeBytes: 7.1 * GB,
      diskTotalBytes: 300 * GB,
      diskFreeBytes: diskFree * GB,
      swapTotalBytes: 8 * GB,
      swapUsedBytes: swapUsed * GB,
    });
  // Under the limits: chosen, and what is close to a limit is noted.
  const p = placeJob(needs, [laptop, nuremberg, falkenstein(18, 4)], now);
  assert.equal(p.chosen?.name, "Loki Cloud");
  assert.equal(
    p.sentence,
    "Loki Cloud: 8 cores at load 1; 7.1 GB of memory free; has git, claude-code. " +
      "Noted: disk 94% full, close to the limit. " +
      "Not g-latitudee7470: its disk is 97% full, 17 GB free. " +
      "Not nuremberg: it is too small for this job (2 cores, 3.0 GB of memory).",
  );
  // With the example's own readings (disk 95.0%) the 7.3 limits drop it too, and the session waits with every reason. The PRD's example chose
  // it; the rule is followed, and the difference is recorded for the PRD.
  const q = placeJob(needs, [laptop, nuremberg, falkenstein(15, 5.1)], now);
  assert.equal(q.chosen, null);
  assert.match(q.sentence, /Not Loki Cloud: its disk is 95% full, 15 GB free\./);
  // Swap alone drops nothing while memory is free (R98); it is noted.
  const r = placeJob(needs, [falkenstein(60, 5.1)], now);
  assert.equal(r.chosen?.name, "Loki Cloud");
  assert.match(r.sentence, /swap 64% used/);
}
console.log("compute-placement: ok");
