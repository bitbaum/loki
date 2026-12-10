// The watchdog for a handed-over PRD (src/lib/prd-build/watchdog.ts, redesign
// PRD 0A.2). Its tests are the PRD's list: kill the agent and it resumes;
// kill the runner and the work moves; quiet for ten minutes and it resumes;
// three failures and the choice is made again, never onto something out;
// everything out is one message and a timed retry.
// Run: npx tsx scripts/test/prd-watchdog.ts
import assert from "node:assert/strict";
import {
  decideQuestion,
  decideWatchdog,
  detectStall,
  recentResumes,
  resumePrompt,
  WATCHDOG_BACKOFF_MS,
  WATCHDOG_RECHECK_MS,
  type SessionObservation,
  type WatchdogAlternative,
  type WatchdogChoice,
  type WatchdogInput,
} from "@/lib/prd-build/watchdog";

const MIN = 60_000;
const now = Date.UTC(2026, 11, 10, 12, 0, 0);
const healthy: SessionObservation = {
  processAlive: true,
  runnerAlive: true,
  exitContractWritten: false,
  waitingOnQuestion: false,
  lastProgressAt: now - 2 * MIN,
  lastCommitAt: now - 20 * MIN,
  startedAt: now - 90 * MIN,
  repeatedFailure: null,
};

// ── What happened ───────────────────────────────────────────────────────────
assert.equal(detectStall(healthy, now), null, "a working session is left alone");
assert.equal(detectStall({ ...healthy, processAlive: false }, now)?.kind, "stopped");
assert.equal(
  detectStall({ ...healthy, processAlive: false, exitContractWritten: true }, now),
  null,
  "a session that finished and wrote its handoff did not stall",
);
assert.equal(detectStall({ ...healthy, runnerAlive: false }, now)?.kind, "crashed");
assert.equal(detectStall({ ...healthy, lastProgressAt: now - 10 * MIN }, now)?.kind, "idle");
assert.equal(detectStall({ ...healthy, lastProgressAt: now - 9 * MIN }, now), null);
assert.equal(
  detectStall({ ...healthy, lastProgressAt: now - 40 * MIN, waitingOnQuestion: true }, now),
  null,
  "waiting on a question is not idle",
);
assert.equal(
  detectStall({ ...healthy, lastProgressAt: null }, now),
  null,
  "no beat reported is unknown, not idle",
);
assert.equal(
  detectStall({ ...healthy, repeatedFailure: { check: "tsc", times: 3 } }, now)?.kind,
  "stuck",
);
assert.equal(detectStall({ ...healthy, repeatedFailure: { check: "tsc", times: 2 } }, now), null);
assert.equal(detectStall({ ...healthy, lastCommitAt: now - 61 * MIN }, now)?.kind, "stuck");
assert.equal(
  detectStall({ ...healthy, lastCommitAt: null, startedAt: now - 30 * MIN }, now),
  null,
  "no commit yet in the first hour is not stuck",
);
assert.equal(
  detectStall({ ...healthy, lastCommitAt: null, startedAt: now - 61 * MIN }, now)?.kind,
  "stuck",
);

// ── What to do ──────────────────────────────────────────────────────────────
const fable: WatchdogChoice = {
  aiTool: "Claude Code",
  model: "Fable",
  effort: "high",
  machine: "Loki Cloud",
};
const alt = (over: Partial<WatchdogAlternative>): WatchdogAlternative => ({
  aiTool: "Claude Code",
  model: "Opus",
  effort: "high",
  machine: "Loki Cloud",
  usable: true,
  usableAt: null,
  ...over,
});
const base: WatchdogInput = {
  itemId: "R12",
  step: "writing the list rows",
  stall: { kind: "idle", cause: "No work printed for 10 minutes." },
  current: fable,
  resumes: [],
  alternatives: [alt({})],
  currentUsable: true,
  now,
};

// Kill the agent, or let it go quiet: it resumes where it was, with backoff.
for (const [resumes, wait, attempt] of [
  [[], WATCHDOG_BACKOFF_MS[0], 1],
  [[now - 30 * MIN], WATCHDOG_BACKOFF_MS[1], 2],
  [[now - 60 * MIN, now - 30 * MIN], WATCHDOG_BACKOFF_MS[2], 3],
] as const) {
  const action = decideWatchdog({ ...base, resumes: [...resumes] });
  assert.equal(action.type, "resume");
  if (action.type !== "resume") throw new Error("unreachable");
  assert.equal(action.at, now + wait);
  assert.equal(action.attempt, attempt);
  assert.deepEqual(action.on, fable, "same AI tool and machine");
  assert.match(action.prompt, /item R12/);
  assert.match(action.prompt, /writing the list rows/);
  assert.match(action.prompt, /No work printed for 10 minutes/);
}
assert.deepEqual(
  [WATCHDOG_BACKOFF_MS[0], WATCHDOG_BACKOFF_MS[1], WATCHDOG_BACKOFF_MS[2]].map((ms) => ms / MIN),
  [1, 5, 15],
);
assert.match(resumePrompt({ ...base, step: null }), /names no step/);

// Resumes older than six hours no longer count.
assert.deepEqual(recentResumes([now - 7 * 60 * MIN, now - 5 * 60 * MIN], now), [
  now - 5 * 60 * MIN,
]);
assert.equal(
  decideWatchdog({ ...base, resumes: [now - 7 * 60 * MIN, now - 6.5 * 60 * MIN, now - 30 * MIN] })
    .type,
  "resume",
);

// Three failures: the choice is made again, and one reported out is never it.
const three = [now - 90 * MIN, now - 60 * MIN, now - 30 * MIN];
{
  const action = decideWatchdog({
    ...base,
    resumes: three,
    alternatives: [
      alt({ aiTool: "Codex", model: "gpt", usable: false, usableAt: now + 4 * 24 * 60 * MIN }),
      alt({ model: "Opus", effort: "high" }),
    ],
  });
  assert.equal(action.type, "switch");
  if (action.type !== "switch") throw new Error("unreachable");
  assert.equal(action.to.model, "Opus", "the tool reported out was skipped");
  assert.equal(action.movedMachine, false);
  assert.match(action.prompt, /item R12/, "the new session is told the item and what failed");
}
// The current choice is out: no resume on it, even with retries left.
{
  const action = decideWatchdog({ ...base, currentUsable: false });
  assert.equal(action.type, "switch");
}
// Kill the runner: the work moves to the other allowed machine at once.
{
  const action = decideWatchdog({
    ...base,
    stall: { kind: "crashed", cause: "The terminal or its runner is gone." },
    alternatives: [alt({ model: "Fable", machine: "g-latitudee7470" })],
  });
  assert.equal(action.type, "switch");
  if (action.type !== "switch") throw new Error("unreachable");
  assert.equal(action.to.machine, "g-latitudee7470");
  assert.equal(action.movedMachine, true);
  assert.match(action.activity, /Moved to g-latitudee7470/);
}

// Everything out: one message with the item, the cause and the next try; a
// timed retry at the earliest known reset. It asks nothing.
{
  const thursday = now + 2 * 24 * 60 * MIN;
  const action = decideWatchdog({
    ...base,
    resumes: three,
    alternatives: [
      alt({ usable: false, usableAt: now + 4 * 24 * 60 * MIN }),
      alt({ aiTool: "Codex", usable: false, usableAt: thursday }),
      alt({ aiTool: "Grok", usable: false, usableAt: null }),
    ],
  });
  assert.equal(action.type, "tell-owner");
  if (action.type !== "tell-owner") throw new Error("unreachable");
  assert.equal(action.retryAt, thursday);
  assert.equal(action.retryIsKnownReset, true);
  assert.match(action.message, /R12 is paused/);
  assert.match(action.message, /No work printed for 10 minutes/);
  assert.match(action.message, /tries again by itself/);
  assert.ok(!action.message.includes("?"), "it does not wait for a reply");
}
// No reset known anywhere: it says so and looks again on a timer.
{
  const action = decideWatchdog({
    ...base,
    resumes: three,
    alternatives: [alt({ usable: false, usableAt: null })],
  });
  if (action.type !== "tell-owner") throw new Error("expected tell-owner");
  assert.equal(action.retryAt, now + WATCHDOG_RECHECK_MS);
  assert.equal(action.retryIsKnownReset, false);
  assert.match(action.message, /none reports when it is back/);
}
// The same input gives the same answer.
assert.deepEqual(decideWatchdog(base), decideWatchdog(base));
// Machines are named, never "Your computer"; it says "AI tool", not "engine".
for (const action of [decideWatchdog(base), decideWatchdog({ ...base, resumes: three })]) {
  const text = JSON.stringify(action);
  assert.ok(!/your computer/i.test(text));
  assert.ok(!/engine/i.test(text));
}

// ── A question mid-run ──────────────────────────────────────────────────────
const remaining = [
  { id: "R12", dependsOn: [] },
  { id: "R12.1", dependsOn: ["R12"] },
  { id: "R13", dependsOn: [] },
];
assert.deepEqual(
  decideQuestion({
    itemId: "R12",
    question: "Which price?",
    covered: { from: "prd", answer: "No price is changed." },
    remaining,
    parked: [],
  }),
  { type: "answer", from: "prd", answer: "No price is changed." },
);
assert.deepEqual(
  decideQuestion({ itemId: "R12", question: "Which price?", covered: null, remaining, parked: [] }),
  {
    type: "park",
    itemId: "R12",
    reason: "Needs the owner: Which price?",
    continueWith: "R13",
  },
  "parked, and the build goes on with the next item that does not depend on it",
);
assert.equal(
  (
    decideQuestion({
      itemId: "R13",
      question: "x",
      covered: null,
      remaining,
      parked: ["R12"],
    }) as { continueWith: string | null }
  ).continueWith,
  null,
);

console.log("prd-watchdog: ok");
