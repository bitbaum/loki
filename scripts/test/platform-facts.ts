// What Platform's checks found, as machine facts (lib/machines/platform-facts;
// redesign PRD 7.3.1, R12.1), and the suggestions they make. Pure.
import assert from "node:assert/strict";
import { platformFacts } from "../../src/lib/machines/platform-facts";
import { machineFactsOf, machineStatusOf } from "../../src/lib/status/model";
import { suggestionsFor } from "../../src/lib/machines/suggestions";

const now = Date.parse("2026-12-10T12:00:00Z");
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000);

// The lines as the server sends them and Loki keeps them (title: body).
const facts = platformFacts(
  [
    {
      title: "⚙️ STILL FAILING",
      description: "appcron-botsmann-rebuild; fleet-reconciler",
      at: at(2),
    },
    { title: "⚙️ STILL FAILING: grub-initrd-fallback", description: null, at: at(1) },
    {
      title:
        "🚨 DISK GC could not free space — still 93% and every safe tier is exhausted. Needs a bigger volume or fewer checkouts.",
      description: null,
      at: at(0.25),
    },
    // An older run of the cleanup: the newest one counts.
    { title: "🚨 DISK GC could not free space — still 91%", description: null, at: at(5) },
    // Not a fact about the machine, and not turned into one.
    { title: "🔑 SSH LOGIN", description: "ubuntu from 10.0.0.2", at: at(1) },
    // A sentence after the colon is not a unit's name.
    { title: "⚙️ STILL FAILING", description: "see the log for details", at: at(1) },
    // A line last said more than a day ago says nothing about today. (A job
    // that has failed for days is said again every few minutes: its time
    // here is the last time, not the first.)
    { title: "⚙️ STILL FAILING: old-unit", description: null, at: at(30) },
  ],
  now,
);
assert.deepEqual(facts.failedUnits, [
  "appcron-botsmann-rebuild",
  "fleet-reconciler",
  "grub-initrd-fallback",
]);
assert.deepEqual(facts.lastCleanup, { at: now - 0.25 * 3_600_000, freedBytes: 0 });
assert.deepEqual(platformFacts([], now), { failedUnits: [], lastCleanup: null });

// In the suggestions: the PRD's own example sentence, and a failed job each.
const cloud = machineStatusOf(
  {
    channel: "cloud",
    observedAt: new Date(now - 30_000),
    runnerVersion: "box-0.8.77",
    machine: {
      hostname: "bitbaum",
      memTotalMb: 15_900,
      memAvailableMb: 6_800,
      diskTotalMb: 150_000,
      diskFreeMb: 10_500, // 93% used
      swapTotalMb: 4_000,
      swapFreeMb: 3_900,
    },
    powerSource: null,
    panes: [],
    aiTools: null,
  } as never,
  { connected: true, now: new Date(now), platform: facts },
);
const care = cloud.care.map((c) => c.text);
assert.ok(
  care.some((t) =>
    /Disk 93% full.*automatic cleanup found nothing to remove at \d\d:\d\d · see what is taking space/.test(
      t,
    ),
  ),
  `the disk line says what the automatic cleanup found:\n${care.join("\n")}`,
);
for (const unit of facts.failedUnits) {
  assert.ok(
    care.some((t) => t.includes(unit)),
    `${unit} appears as a suggestion`,
  );
}
// Without Platform's facts nothing about jobs or cleanup is said.
const plain = suggestionsFor(machineFactsOf(cloud, new Date(now)), now);
assert.ok(!plain.some((c) => /fleet-reconciler|automatic cleanup/.test(c.text)));
console.log("platform-facts: ok");
