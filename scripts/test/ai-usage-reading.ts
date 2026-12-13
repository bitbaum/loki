// How much of an AI tool is left (lib/ai-usage/reading; redesign PRD 7.9,
// R12.2). The rule under test: missing, stale or unparseable is "unknown",
// never full.
import assert from "node:assert/strict";
import {
  mayStartOn,
  readingFromQuotaRow,
  usageSource,
  usageState,
  usageWarning,
  usageWords,
  type UsageReading,
} from "../../src/lib/ai-usage/reading";

const now = Date.parse("2026-12-10T12:45:00Z");
const clock = {
  time: (ms: number) => new Date(ms).toISOString().slice(11, 16),
  dayTime: (ms: number) =>
    `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(ms).getUTCDay()]} ${new Date(ms).toISOString().slice(11, 16)}`,
};
const reading = (over: Partial<UsageReading> = {}): UsageReading => ({
  tool: "claude",
  toolName: "Claude",
  model: null,
  kind: "subscription",
  window: "week",
  leftShare: 0.64,
  left: null,
  limit: null,
  unit: null,
  resetsAt: "2026-12-14T09:00:00Z",
  source: "the session's own status output",
  readAt: "2026-12-10T12:40:00Z",
  ...over,
});

// The PRD's own example.
assert.equal(
  usageWords(reading(), now, clock),
  "Claude · your Claude plan · 64% of the week left · resets Mon 09:00 · read 12:40",
);
assert.equal(
  usageSource(reading(), clock),
  "From the session's own status output, read Thu 12:40.",
);

// Missing: unknown, with the tool's name when it is known. Never full.
assert.deepEqual(usageState(null, now), { state: "unknown", why: "not read" });
assert.equal(usageWords(null, now, clock, "Codex"), "Codex · unknown");
assert.equal(usageWords(null, now, clock), "AI tool · unknown");

// Stale: older than six hours, or its window has started again since.
const old = reading({ readAt: "2026-12-10T05:00:00Z" });
assert.deepEqual(usageState(old, now), { state: "unknown", why: "stale" });
assert.equal(
  usageWords(old, now, clock),
  "Claude · your Claude plan · unknown (last read is too old)",
);
assert.deepEqual(
  usageState(reading({ leftShare: 0, resetsAt: "2026-12-10T12:00:00Z" }), now),
  { state: "unknown", why: "stale" },
  "a window that has reset: 'none left' from before says nothing about now",
);

// Unparseable: a share outside 0 to 1, an amount with no limit, a broken time.
for (const bad of [
  reading({ leftShare: 1.4 }),
  reading({ leftShare: -0.1 }),
  reading({ leftShare: null, left: 500, limit: null }),
  reading({ leftShare: Number.NaN }),
  reading({ readAt: "yesterday" }),
]) {
  assert.equal(usageState(bad, now).state, "unknown", JSON.stringify(bad));
  assert.doesNotMatch(usageWords(bad, now, clock), /100%|full|\d+% /);
}

// Out: a fresh reading that says nothing is left.
const out = reading({ leftShare: 0 });
assert.equal(
  usageWords(out, now, clock),
  "Claude · your Claude plan · none left this week · resets Mon 09:00 · read 12:40",
);
assert.equal(mayStartOn(out, now), false, "a session does not start on a tool reported out");
// Unknown never refuses: a silent reader must not stop all work.
assert.equal(mayStartOn(null, now), true);
assert.equal(mayStartOn(old, now), true);
assert.equal(mayStartOn(reading(), now), true);

// Warnings at 80% and 100% used; none when unknown.
assert.equal(usageWarning(reading({ leftShare: 0.2 }), now), "warn");
assert.equal(usageWarning(reading({ leftShare: 0.21 }), now), null);
assert.equal(usageWarning(out, now), "out");
assert.equal(usageWarning(old, now), null);
assert.equal(usageWarning(null, now), null);

// A row of provider_quota: an amount and a limit become a share; whose key says what pays.
const row = {
  keyOwner: "platform",
  provider: "groq",
  model: "llama-3.3-70b",
  scope: "requests",
  windowKind: "day",
  quotaLimit: 1000,
  remaining: 250,
  resetAt: new Date("2026-12-11T00:00:00Z"),
  observedAt: new Date("2026-12-10T12:44:00Z"),
};
const fromRow = readingFromQuotaRow(row, { groq: "Groq" });
assert.equal(
  usageWords(fromRow, now, clock),
  "Groq llama-3.3-70b · Loki's AI · 25% of the day left · resets Fri 00:00 · read 12:44",
);
assert.equal(readingFromQuotaRow({ ...row, keyOwner: "user-1" }).kind, "own_key");
// 0 remaining with no limit is still out; some remaining with no limit is unknown.
assert.equal(
  usageWarning(readingFromQuotaRow({ ...row, quotaLimit: null, remaining: 0 }), now),
  "out",
);
assert.equal(
  usageState(readingFromQuotaRow({ ...row, quotaLimit: null, remaining: 40 }), now).state,
  "unknown",
);
console.log("ai-usage-reading: ok");
