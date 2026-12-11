// Capacity gates and self-help (src/lib/prd-build/capacity.ts, redesign PRD
// 3.2 and 0A.3): each gate against the PRD's own readings, "not reported" is
// never a pass, and a failed gate is handled clean → move → wait, with the
// owner told only after six hours of every machine failing.
// Run: npx tsx scripts/test/prd-capacity.ts
import assert from "node:assert/strict";
import {
  checkGates,
  decideSelfHelp,
  parseDf,
  parseMeminfo,
  renderVerdict,
  type CapacityReading,
} from "@/lib/prd-build/capacity";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const now = Date.UTC(2026, 11, 10, 11, 0, 0);
const cloud = (over: Partial<CapacityReading> = {}): CapacityReading => ({
  machine: "Loki Cloud",
  kind: "loki-cloud",
  diskTotalBytes: 150 * GB,
  diskFreeBytes: 30 * GB,
  swapTotalBytes: 8191 * MB,
  swapUsedBytes: 1000 * MB,
  memAvailableBytes: 6.4 * GB,
  load: 1.87,
  heavyLockFree: true,
  readAt: now,
  ...over,
});
const laptop = (over: Partial<CapacityReading> = {}): CapacityReading => ({
  ...cloud(),
  machine: "g-latitudee7470",
  kind: "own-computer",
  diskTotalBytes: 233 * GB,
  diskFreeBytes: 40 * GB,
  ...over,
});

// ── The gates, against the PRD's 10 Dec readings ────────────────────────────
// Falkenstein swap 5,888 of 8,191 MB is 72%: a session cannot start.
{
  const v = checkGates(cloud({ swapUsedBytes: 5888 * MB }), "session-start");
  assert.equal(v.state, "fail");
  assert.match(v.gates[0].says, /swap under 60%; it is 72%/);
}
assert.equal(checkGates(cloud({ swapUsedBytes: 4000 * MB }), "session-start").state, "pass");
// Exactly 60% is not under 60%.
assert.equal(
  checkGates(cloud({ swapTotalBytes: 1000, swapUsedBytes: 600 }), "session-start").state,
  "fail",
);
// A machine with no swap has none in use.
assert.equal(
  checkGates(cloud({ swapTotalBytes: 0, swapUsedBytes: 0 }), "session-start").state,
  "pass",
);
// Not reported is neither pass nor fail.
assert.equal(
  checkGates(cloud({ swapTotalBytes: null, swapUsedBytes: null }), "session-start").state,
  "not-reported",
);
// The laptop starts on free disk: 6.7 GB of 233 fails, 15 GB passes.
assert.equal(checkGates(laptop({ diskFreeBytes: 6.7 * GB }), "session-start").state, "fail");
assert.equal(checkGates(laptop({ diskFreeBytes: 15 * GB }), "session-start").state, "pass");
// Swap is not the laptop's start gate, disk is not the cloud's.
assert.deepEqual(
  checkGates(laptop(), "session-start").gates.map((g) => g.gate),
  ["disk"],
);
assert.deepEqual(
  checkGates(cloud(), "session-start").gates.map((g) => g.gate),
  ["swap"],
);

// Heavy step: disk under 95%, 3 GB of memory, the lock free.
// Falkenstein at 93% (11 GB free of 150) passes a heavy step …
assert.equal(checkGates(cloud({ diskFreeBytes: 11 * GB }), "heavy-step").state, "pass");
// … and fails the fallback verify, which needs under 90%.
{
  const v = checkGates(cloud({ diskFreeBytes: 11 * GB }), "fallback-verify");
  assert.equal(v.state, "fail");
  assert.deepEqual(
    v.gates.filter((g) => g.state === "fail").map((g) => g.gate),
    ["disk"],
  );
}
// The laptop at 97% fails a heavy step.
assert.equal(checkGates(laptop({ diskFreeBytes: 6.7 * GB }), "heavy-step").state, "fail");
assert.equal(checkGates(cloud({ memAvailableBytes: 2.9 * GB }), "heavy-step").state, "fail");
assert.equal(checkGates(cloud({ heavyLockFree: false }), "heavy-step").state, "fail");
assert.equal(checkGates(cloud({ heavyLockFree: null }), "heavy-step").state, "not-reported");
// Fallback verify also needs 5 GB and load under 4.
assert.equal(checkGates(cloud({ memAvailableBytes: 4 * GB }), "fallback-verify").state, "fail");
assert.equal(checkGates(cloud({ load: 4.2 }), "fallback-verify").state, "fail");
assert.equal(checkGates(cloud(), "fallback-verify").state, "pass");
// A failure beats a missing reading.
assert.equal(
  checkGates(cloud({ memAvailableBytes: null, diskFreeBytes: 1 * GB }), "heavy-step").state,
  "fail",
);

// ── Self-help: clean, move, wait ────────────────────────────────────────────
const pass = checkGates(cloud(), "heavy-step");
const fullLaptop = checkGates(laptop({ diskFreeBytes: 6.7 * GB }), "heavy-step");
const base = {
  step: "heavy-step" as const,
  cleanedHere: false,
  other: pass,
  allFailingSince: null,
  ownerTold: false,
  now,
};
assert.deepEqual(decideSelfHelp({ ...base, here: pass }), { type: "proceed", on: "Loki Cloud" });
// 1. A full disk: clean first, on that machine, before anything moves.
{
  const a = decideSelfHelp({ ...base, here: fullLaptop });
  assert.equal(a.type, "clean");
  assert.match((a as { says: string }).says, /g-latitudee7470/);
  assert.match((a as { says: string }).says, /regenerable/);
}
// 2. Cleaned and still failing: move to the other machine when it passes.
{
  const a = decideSelfHelp({ ...base, here: fullLaptop, cleanedHere: true });
  assert.deepEqual([a.type, (a as { to?: string }).to], ["move", "Loki Cloud"]);
}
// Swap cannot be cleaned away: it moves at once.
{
  const swapped = checkGates(cloud({ swapUsedBytes: 5888 * MB }), "session-start");
  const laptopOk = checkGates(laptop(), "session-start");
  const a = decideSelfHelp({ ...base, step: "session-start", here: swapped, other: laptopOk });
  assert.deepEqual([a.type, (a as { to?: string }).to], ["move", "g-latitudee7470"]);
}
// Only the lock is busy: wait your turn; nothing is cleaned or moved.
assert.equal(
  decideSelfHelp({ ...base, here: checkGates(cloud({ heavyLockFree: false }), "heavy-step") }).type,
  "wait-for-lock",
);
// 3. Both fail: wait. The owner is not told before six hours …
const bothFail = {
  ...base,
  here: fullLaptop,
  cleanedHere: true,
  other: checkGates(cloud({ diskFreeBytes: 2 * GB }), "heavy-step"),
};
{
  const a = decideSelfHelp({ ...bothFail, allFailingSince: now - 5 * 3_600_000 });
  assert.equal(a.type, "wait");
  assert.equal((a as { tellOwner: boolean }).tellOwner, false);
}
// … is told once at six …
{
  const a = decideSelfHelp({ ...bothFail, allFailingSince: now - 6 * 3_600_000 });
  assert.equal((a as { tellOwner: boolean }).tellOwner, true);
  assert.match((a as { says: string }).says, /g-latitudee7470.*Loki Cloud/s);
}
// … and not again.
assert.equal(
  (
    decideSelfHelp({ ...bothFail, allFailingSince: now - 9 * 3_600_000, ownerTold: true }) as {
      tellOwner: boolean;
    }
  ).tellOwner,
  false,
);
// No reading on the other machine is not a place to move to.
assert.equal(
  decideSelfHelp({
    ...base,
    here: fullLaptop,
    cleanedHere: true,
    other: checkGates(cloud({ diskFreeBytes: null }), "heavy-step"),
  }).type,
  "wait",
);
// No other machine allowed.
assert.match(
  (
    decideSelfHelp({ ...base, here: fullLaptop, cleanedHere: true, other: null }) as {
      says: string;
    }
  ).says,
  /No other machine is allowed/,
);

// ── Reading a machine ───────────────────────────────────────────────────────
assert.deepEqual(
  parseDf(
    "Filesystem     1024-blocks      Used Available Capacity Mounted on\n/dev/sda1        157286400 146276352  11010048      93% /\n",
  ),
  { totalBytes: 157286400 * 1024, freeBytes: 11010048 * 1024 },
);
assert.equal(parseDf("df: no such file"), null);
assert.deepEqual(
  parseMeminfo(
    "MemTotal: 16000000 kB\nMemAvailable:    6710886 kB\nSwapTotal: 8387580 kB\nSwapFree: 2358268 kB\n",
  ),
  {
    memAvailableBytes: 6710886 * 1024,
    swapTotalBytes: 8387580 * 1024,
    swapUsedBytes: (8387580 - 2358268) * 1024,
  },
);
assert.deepEqual(parseMeminfo("MemTotal: 1 kB\n"), {
  memAvailableBytes: null,
  swapTotalBytes: null,
  swapUsedBytes: null,
});
// The record names the machine and says "not reported" in words.
{
  const text = renderVerdict(checkGates(cloud({ heavyLockFree: null }), "heavy-step"));
  assert.match(text, /^Loki Cloud · heavy-step · not reported · read 2026-12-10T11:00:00/);
  assert.match(text, /heavy-lock: not reported/);
  assert.ok(!/your computer/i.test(text));
}

console.log("prd-capacity: ok");
