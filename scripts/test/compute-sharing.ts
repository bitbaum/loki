// Who may use whose machine, and what happens when its owner comes back
// (lib/compute/sharing; redesign PRD 7.11, items R12.5 and R12.6). Pure.
import assert from "node:assert/strict";
import {
  mayStart,
  moveSharedJob,
  type ShareRequest,
  type SharedJob,
} from "../../src/lib/compute/sharing";
import type { MachineProfile } from "../../src/lib/compute/placement";
import { needsFor } from "../../src/config/job-needs";

const now = Date.parse("2026-12-11T02:00:00Z");
const MIN = 60_000;
const req = (over: Partial<ShareRequest> = {}): ShareRequest => ({
  person: "ana",
  askedAt: null,
  answer: null,
  usedHoursToday: 0,
  hours: 1,
  ...over,
});
const away = { ownerUsing: false, paidSharingOpen: false } as const;
const atIt = { ownerUsing: true, paidSharingOpen: false } as const;

// ── Always open to trusted people ───────────────────────────────────────────
{
  const rule = { mode: "trusted", trusted: ["ana"] } as const;
  assert.deepEqual(mayStart(rule, req(), away, now), {
    start: true,
    why: "Its owner lets your jobs start without asking.",
  });
  assert.equal(mayStart(rule, req({ person: "stranger" }), away, now).start, false);
  // Never beside the owner, and "not reported" is not "away".
  assert.equal(mayStart(rule, req(), atIt, now).start, false);
  assert.equal(
    mayStart(rule, req(), { ownerUsing: null, paidSharingOpen: false }, now).start,
    false,
  );
}

// ── Ask me each time: not before a yes, and no answer in time is a no ───────
{
  const rule = { mode: "ask", askTimeoutMs: 10 * MIN } as const;
  const first = mayStart(rule, req(), away, now);
  assert.deepEqual(first, { start: false, next: "ask", why: "Its owner is asked each time." });
  const waiting = mayStart(rule, req({ askedAt: now - 3 * MIN }), away, now);
  assert.equal(!waiting.start && waiting.next, "wait");
  const late = mayStart(rule, req({ askedAt: now - 10 * MIN }), away, now);
  assert.deepEqual(late, {
    start: false,
    next: "refused",
    why: "Its owner did not answer within 10 minutes, which counts as no.",
  });
  assert.equal(
    mayStart(rule, req({ askedAt: now - MIN, answer: "allowed" }), away, now).start,
    true,
  );
  const no = mayStart(rule, req({ askedAt: now - MIN, answer: "refused" }), away, now);
  assert.equal(!no.start && no.next, "refused");
  // A yes that came late still counts: the owner said yes.
  assert.equal(
    mayStart(rule, req({ askedAt: now - 60 * MIN, answer: "allowed" }), away, now).start,
    true,
  );
}

// ── Open when idle ──────────────────────────────────────────────────────────
assert.equal(mayStart({ mode: "idle" }, req({ person: "anyone" }), away, now).start, true);
assert.equal(mayStart({ mode: "idle" }, req(), atIt, now).start, false);

// ── A standing allowance, with its limit ────────────────────────────────────
{
  const rule = { mode: "allowance", allowance: { people: ["ana"], hoursPerDay: 4 } } as const;
  assert.equal(mayStart(rule, req({ usedHoursToday: 2.5, hours: 1.5 }), away, now).start, true);
  const over = mayStart(rule, req({ usedHoursToday: 3.5, hours: 1 }), away, now);
  assert.deepEqual(over, {
    start: false,
    next: "wait",
    why: "Your allowance here is 4 hours a day and 0.5 are left today.",
  });
  assert.equal(mayStart(rule, req({ person: "ben" }), away, now).start, false);
}

// ── Paid: off until paid sharing is open ────────────────────────────────────
assert.deepEqual(mayStart({ mode: "paid" }, req(), away, now), {
  start: false,
  next: "refused",
  why: "Paid sharing is not open yet.",
});
assert.equal(
  mayStart({ mode: "paid" }, req(), { ownerUsing: false, paidSharingOpen: true }, now).start,
  true,
);

// ── The owner comes back: the job steps aside and moves, nobody is asked ────
const GB = 1024 ** 3;
const machine = (name: string, over: Partial<MachineProfile> = {}): MachineProfile => ({
  id: name,
  name,
  tier: "shared",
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
  software: { git: true, node: true, pnpm: true },
  installs: "none",
  allows: ["build", "small-check"],
  secretsAllowed: true,
  powerScore: null,
  pricePerHour: null,
  freeSlots: null,
  ...over,
});
const job = (over: Partial<SharedJob> = {}): SharedJob => ({
  name: "Loki build",
  resume: "restart",
  savedAt: null,
  secretsForTrustedOnly: false,
  ...over,
});
const from = { id: "ben-laptop", name: "ben-laptop" };
const base = {
  from,
  because: "owner-back",
  needs: needsFor("build"),
  now,
  trustedMachineIds: new Set<string>(),
} as const;
{
  const machines = [machine("ben-laptop", { ownerUsing: true }), machine("cara-desktop")];
  const moved = moveSharedJob({ ...base, job: job(), machines });
  assert.equal(moved.stepAside, true);
  assert.equal(moved.to?.name, "cara-desktop");
  assert.equal(moved.how, "restart");
  assert.equal(
    moved.activity,
    "Loki build moved from ben-laptop to cara-desktop because its owner came back. It starts again there.",
  );
  // A long job continues from where it was saved.
  const long = moveSharedJob({
    ...base,
    job: job({ resume: "checkpoint", savedAt: now - 4 * MIN }),
    machines,
  });
  assert.equal(long.how, "continue");
  assert.match(long.activity, /It continues from the step saved at 01:56\.$/);
  // Saved at steps but never saved yet: it starts again, and says so.
  assert.equal(
    moveSharedJob({ ...base, job: job({ resume: "checkpoint" }), machines }).how,
    "restart",
  );
  // The machine it left is never the one it moves to, even if it looks free again.
  const only = moveSharedJob({ ...base, job: job(), machines: [machine("ben-laptop")] });
  assert.equal(only.to, null);
}
// No other machine has room: it waits and continues later.
{
  const waits = moveSharedJob({
    ...base,
    job: job(),
    machines: [
      machine("ben-laptop", { ownerUsing: true }),
      machine("cara-desktop", { ownerUsing: true }),
    ],
  });
  assert.deepEqual({ to: waits.to, how: waits.how }, { to: null, how: "wait" });
  assert.equal(
    waits.activity,
    "Loki build left ben-laptop because its owner came back. It waits for a machine with room and continues then.",
  );
}
// Secrets for trusted machines only: not to a stranger's machine; a trusted one, or wait.
{
  const machines = [
    machine("ben-laptop", { ownerUsing: true }),
    machine("stranger-box"),
    machine("cara-desktop"),
  ];
  const secret = job({ secretsForTrustedOnly: true });
  const trusted = moveSharedJob({
    ...base,
    job: secret,
    machines,
    trustedMachineIds: new Set(["cara-desktop"]),
  });
  assert.equal(trusted.to?.name, "cara-desktop");
  const none = moveSharedJob({ ...base, job: secret, machines });
  assert.equal(none.to, null);
  assert.match(none.activity, /It carries secrets for trusted machines only\.$/);
  // One's own machine is always trusted.
  const own = moveSharedJob({
    ...base,
    job: secret,
    machines: [...machines, machine("mine", { tier: "own", allows: null })],
  });
  assert.equal(own.to?.name, "mine");
}
// The shared machine goes offline mid-job: the same move, with its own reason.
assert.match(
  moveSharedJob({ ...base, because: "offline", job: job(), machines: [machine("cara-desktop")] })
    .activity,
  /^Loki build moved from ben-laptop to cara-desktop because it went offline\./,
);
console.log("compute-sharing: ok");
