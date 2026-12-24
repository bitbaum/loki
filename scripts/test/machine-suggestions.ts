// Machine-care suggestions (src/lib/machines/suggestions.ts, redesign PRD 7.3
// and 7.3.1): the fixed order, the thresholds from the one config file, the
// PRD's acceptance sentences, and "not reported" producing nothing.
// Run: npx tsx scripts/test/machine-suggestions.ts
import assert from "node:assert/strict";
import {
  diskLevel,
  suggestionsFor,
  topSuggestions,
  type MachineFacts,
} from "@/lib/machines/suggestions";

const GB = 1024 ** 3;
const now = Date.UTC(2026, 11, 10, 12, 40, 0);
const facts = (over: Partial<MachineFacts> = {}): MachineFacts => ({
  name: "Loki Cloud",
  canClean: true,
  diskTotalBytes: 150 * GB,
  diskFreeBytes: 60 * GB,
  memAvailableBytes: 6 * GB,
  swapTotalBytes: 8 * GB,
  swapUsedBytes: 1 * GB,
  load: 1.8,
  cores: 8,
  loadHighForMs: null,
  lastHeartbeatAt: now - 30_000,
  heartbeatIntervalMs: 60_000,
  readAt: now,
  cleanupWouldFreeBytes: null,
  lastCleanup: null,
  failedUnits: [],
  idleSessions: [],
  ownerDecides: [],
  queuedWaits: 0,
  ...over,
});

// A healthy machine gets no suggestion.
assert.deepEqual(suggestionsFor(facts(), now), []);

// Disk levels: warn at 80% or under 15 GB free, bad at 95% or under 5 GB.
assert.equal(diskLevel(facts()).level, "ok");
assert.equal(diskLevel(facts({ diskFreeBytes: 30 * GB })).level, "warn"); // 80%
assert.equal(diskLevel(facts({ diskFreeBytes: 32 * GB })).level, "ok"); // 78.7%
assert.equal(diskLevel(facts({ diskTotalBytes: 50 * GB, diskFreeBytes: 14 * GB })).level, "warn");
assert.equal(diskLevel(facts({ diskFreeBytes: 7 * GB })).level, "bad"); // 95.3%
assert.equal(diskLevel(facts({ diskTotalBytes: 40 * GB, diskFreeBytes: 4 * GB })).level, "bad");
assert.equal(diskLevel(facts({ diskFreeBytes: null })).level, "not-reported");

// The PRD's acceptance: disk at 93%, cleanup found nothing at 11:44.
{
  const s = suggestionsFor(
    facts({
      diskFreeBytes: 10.5 * GB,
      lastCleanup: { at: Date.UTC(2026, 11, 10, 11, 44), freedBytes: 0 },
    }),
    now,
  );
  assert.equal(s.length, 1);
  assert.equal(
    s[0].text,
    "Disk 93% full, 11 GB free · read 12:40 · automatic cleanup found nothing to remove at 11:44 · see what is taking space",
  );
  assert.equal(s[0].action, "see-space");
}
// A cleanup plan with something to free offers to clean.
{
  const s = suggestionsFor(facts({ diskFreeBytes: 10 * GB, cleanupWouldFreeBytes: 14 * GB }), now);
  assert.match(s[0].text, /a cleanup of regenerable files would free 14 GB/);
  assert.equal(s[0].action, "clean");
}
// A watch-only machine is not offered a cleanup Loki cannot run.
{
  const s = suggestionsFor(
    facts({
      name: "nuremberg",
      canClean: false,
      diskFreeBytes: 10 * GB,
      cleanupWouldFreeBytes: 9 * GB,
    }),
    now,
  );
  assert.equal(s[0].action, "see-space");
  assert.match(s[0].text, /empty the trash and remove downloads/, "what the person can do");
  assert.match(s[0].text, /up to date, Loki can make room/);
}
// A machine Loki can clean, with no cleanup plan yet, names leftover work.
{
  const s = suggestionsFor(facts({ diskFreeBytes: 10 * GB }), now);
  assert.equal(s[0].action, "clean");
  assert.match(s[0].text, /leftover session worktrees and regenerable caches/);
  assert.match(s[0].text, /Nothing is deleted until you say so/);
}
// A failed unit appears as a suggestion.
assert.deepEqual(
  suggestionsFor(facts({ failedUnits: ["fleet-reconciler"] }), now).map((s) => s.text),
  ["A scheduled job failed: fleet-reconciler"],
);
// A stale heartbeat (more than three intervals) says the readings are old.
{
  const s = suggestionsFor(facts({ lastHeartbeatAt: now - 4 * 60_000 }), now);
  assert.equal(s[0].level, "bad");
  assert.match(s[0].text, /^No word from Loki Cloud since 12:36/);
  assert.equal(suggestionsFor(facts({ lastHeartbeatAt: now - 3 * 60_000 }), now).length, 0);
}
// Swap above 60% holds nothing back (lane-admission); idle sessions are offered for closing.
{
  const swap = { swapUsedBytes: 5.9 * GB };
  assert.match(
    suggestionsFor(facts(swap), now)[0].text,
    /^Swap 74% used · read 12:40 · work here may be slow; new sessions still start/,
  );
  const withIdle = suggestionsFor(
    facts({
      ...swap,
      idleSessions: [
        { name: "loki~1", idleMs: 7 * 3_600_000 },
        { name: "loki~2", idleMs: 2 * 3_600_000 },
      ],
    }),
    now,
  );
  assert.match(withIdle[0].text, /1 session has printed nothing for 7 h or more/);
  assert.equal(withIdle[0].action, "close-idle");
}
// Load counts only above 1.5 × cores for 15 minutes.
assert.equal(suggestionsFor(facts({ load: 13, loadHighForMs: 10 * 60_000 }), now).length, 0);
assert.match(
  suggestionsFor(facts({ load: 13, loadHighForMs: 16 * 60_000 }), now)[0].text,
  /^Load 13\.0 on 8 cores for 16 minutes/,
);

// The order is fixed: fix, use idle, the owner decides, add capacity.
{
  const s = suggestionsFor(
    facts({
      name: "g-latitudee7470",
      diskTotalBytes: 233 * GB,
      diskFreeBytes: 6.7 * GB,
      swapUsedBytes: 7.7 * GB,
      cleanupWouldFreeBytes: 3 * GB,
      ownerDecides: [{ what: "database dumps", bytes: 2 * GB }],
      failedUnits: ["grub-initrd-fallback"],
      queuedWaits: 2,
    }),
    now,
  );
  assert.deepEqual(
    s.map((x) => x.kind),
    ["fix", "fix", "use-idle", "owner-decides", "add-capacity"],
  );
  assert.match(s[3].text, /Loki never removes these; you choose which stay/);
  assert.match(s[0].text, /^Disk 97% full, 6\.7 GB free/);
  for (const x of s) assert.equal(x.machine, "g-latitudee7470");
  assert.ok(!/your computer/i.test(JSON.stringify(s)));
}
// More capacity is not suggested while cleaning would be enough.
{
  const s = suggestionsFor(facts({ diskFreeBytes: 4 * GB, cleanupWouldFreeBytes: 30 * GB }), now);
  assert.ok(!s.some((x) => x.kind === "add-capacity"));
}
// … and not on a guess: with no cleanup plan made, nobody knows what cleaning frees.
assert.ok(
  !suggestionsFor(facts({ diskFreeBytes: 4 * GB }), now).some((x) => x.kind === "add-capacity"),
);
// It is, when even cleaning and every backup would leave it short.
{
  const s = suggestionsFor(
    facts({
      diskFreeBytes: 4 * GB,
      cleanupWouldFreeBytes: 2 * GB,
      ownerDecides: [{ what: "backups", bytes: 3 * GB }],
    }),
    now,
  );
  assert.match(s.at(-1)?.text ?? "", /would have 9\.0 GB free\. It needs more disk\./);
}

// Not reported is never zero: no disk, memory or swap reading, no suggestion.
assert.deepEqual(
  suggestionsFor(
    facts({
      diskTotalBytes: null,
      diskFreeBytes: null,
      memAvailableBytes: null,
      swapTotalBytes: null,
      swapUsedBytes: null,
      load: null,
      lastHeartbeatAt: null,
    }),
    now,
  ),
  [],
);

// At most three on the overview; the order holds across machines, bad first.
{
  const all = [
    ...suggestionsFor(facts({ failedUnits: ["a", "b"], queuedWaits: 3 }), now),
    ...suggestionsFor(facts({ name: "g-latitudee7470", diskFreeBytes: 4 * GB }), now),
  ];
  const top = topSuggestions(all);
  assert.equal(top.length, 3);
  assert.equal(top[0].machine, "g-latitudee7470");
  assert.equal(top[0].level, "bad");
  assert.ok(top.every((s) => s.kind === "fix"));
}

console.log("machine-suggestions: ok");
