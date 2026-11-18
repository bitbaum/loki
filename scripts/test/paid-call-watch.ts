// The paid-call watch: what it tells the owner, when, and when it must stay
// quiet. The scenario this pins against: 10-11 Nov 2026, ~145 000 paid Gemini
// calls in two days, every one logged `paid: true`, none of them read.
import assert from "node:assert/strict";
import type { UsageEvent } from "@bitbaum/ai-kit";
import {
  MAX_EMAILS_PER_DAY,
  MAX_LEVEL,
  afterNotifying,
  blindEmail,
  dueFindings,
  emptyState,
  emailsSent,
  levelOf,
  mayEmail,
  paidCallEmail,
  paidFindings,
  parseState,
  pruned,
} from "../../src/lib/ai/paid-call-watch";

const DAY = "2026-11-10";
const T0 = Date.parse(`${DAY}T21:00:00Z`);
const ev = (over: Partial<UsageEvent> = {}, i = 0): UsageEvent => ({
  t: T0 + i, // 1 ms apart: a big batch stays inside one UTC day
  app: "SOLON",
  provider: "google",
  model: "gemini-flash-latest",
  feature: "law-translate",
  outcome: "served",
  paid: true,
  byok: false,
  ...over,
});
const many = (n: number, over: Partial<UsageEvent> = {}) =>
  Array.from({ length: n }, (_, i) => ev(over, i));

// ── Only a served call on a billing provider with the platform's key counts.
{
  const events = [
    ev({ paid: false }, 1), // a free vendor
    ev({ byok: true }, 2), // a reader's own key: their bill
    ev({ outcome: "failed" }, 3), // did not answer: not billed
    ev({ outcome: "refused" }, 4), // the gate said no
    ev({}, 5),
  ];
  const f = paidFindings(events);
  assert.equal(f.length, 1);
  assert.equal(f[0]!.calls, 1);
  assert.equal(f[0]!.key, `${DAY}|SOLON|google|gemini-flash-latest|law-translate`);
}

// ── Kinds are separate: another app, model, feature or day is its own finding.
{
  const f = paidFindings([
    ev({}, 1),
    ev({ app: "LOKI" }, 2),
    ev({ model: "gemini-pro-latest" }, 3),
    ev({ feature: "law-ask" }, 4),
    ev({ t: T0 + 86_400_000 }, 5),
  ]);
  assert.equal(f.length, 5);
}

// ── levelOf: 1-9 → 0, 10-99 → 1, … and it stops at MAX_LEVEL.
for (const [calls, level] of [
  [1, 0],
  [9, 0],
  [10, 1],
  [99, 1],
  [100, 2],
  [1000, 3],
  [20_000, 4],
  [100_000, 5],
  [10_000_000, MAX_LEVEL],
] as const)
  assert.equal(levelOf(calls), level, `${calls} calls`);

// ── The first paid call is due; the same level is not due again.
{
  let state = emptyState();
  const first = paidFindings(many(1));
  assert.equal(dueFindings(state, first).length, 1, "first paid call → tell");
  state = afterNotifying(state, first, DAY);
  assert.equal(dueFindings(state, paidFindings(many(1))).length, 0, "same level → quiet");
  assert.equal(dueFindings(state, paidFindings(many(9))).length, 0, "9 calls is still level 0");
}

// ── The failure a once-per-kind rule would repeat: one harmless call, then 20 000.
{
  let state = emptyState();
  state = afterNotifying(state, paidFindings(many(1)), DAY); // 1 call: told
  const later = paidFindings(many(20_000));
  const due = dueFindings(state, later);
  assert.equal(due.length, 1, "the 20 000th call must not hide behind the first");
  assert.equal(due[0]!.level, 4);
}

// ── A runaway day's worth of calls of one kind is summarised, not a crash.
{
  const f = paidFindings(many(150_000));
  assert.equal(f.length, 1);
  assert.equal(f[0]!.calls, 150_000);
  assert.equal(f[0]!.level, 5);
  assert.equal(f[0]!.lastAt - f[0]!.firstAt, 149_999);
}

// ── Replay a whole runaway in 5-minute runs: it speaks once per level, never past the cap.
{
  const base = paidFindings(many(1))[0]!;
  const at = (calls: number) => [{ ...base, calls, level: levelOf(calls) }];
  let state = emptyState();
  let sent = 0;
  for (let calls = 1; calls <= 145_000; calls += 37) {
    const due = dueFindings(state, at(calls));
    if (due.length && mayEmail(state, DAY)) {
      state = afterNotifying(state, due, DAY);
      sent++;
    }
  }
  assert.ok(sent >= 5, `a runaway to 145 000 calls is told about (${sent} emails)`);
  assert.ok(sent <= MAX_LEVEL + 1, `and once per level, not per run (${sent})`);
  assert.ok(sent <= MAX_EMAILS_PER_DAY);
}

// ── The daily cap holds even when many kinds fire at once.
{
  let state = emptyState();
  for (let i = 0; i < MAX_EMAILS_PER_DAY; i++) {
    assert.equal(mayEmail(state, DAY), true, `email ${i + 1} is allowed`);
    state = afterNotifying(state, paidFindings(many(1, { model: `m${i}` })), DAY);
  }
  assert.equal(emailsSent(state, DAY), MAX_EMAILS_PER_DAY);
  assert.equal(mayEmail(state, DAY), false, "the cap stops the next one");
  assert.equal(mayEmail(state, "2026-11-11"), true, "and resets with the UTC day");
}

// ── Old state is dropped, today's and yesterday's are kept; the blind key survives.
{
  const state = {
    notified: { "2026-11-01|a|b|c|d": 1, "2026-11-10|a|b|c|d": 2, "2026-11-10|blind": 0 },
    emails: { "2026-11-01": 3, "2026-11-10": 4 },
  };
  const p = pruned(state, "2026-11-10");
  assert.deepEqual(Object.keys(p.notified).sort(), ["2026-11-10|a|b|c|d", "2026-11-10|blind"]);
  assert.deepEqual(p.emails, { "2026-11-10": 4 });
}

// ── A damaged state file is an empty state, never a crash.
for (const raw of [null, "", "{", "[]", '{"notified":5,"emails":"x"}'])
  assert.deepEqual(parseState(raw), emptyState(), String(raw));
assert.deepEqual(parseState('{"notified":{"k":2,"j":"x"},"emails":{"d":1}}'), {
  notified: { k: 2 },
  emails: { d: 1 },
});

// ── What the mail says.
{
  const one = paidCallEmail(paidFindings(many(3)), 0);
  assert.match(one.subject, /SOLON/);
  assert.match(one.subject, /google\/gemini-flash-latest/);
  assert.match(one.subject, /3 so far/);
  assert.match(one.text, /law-translate/);
  assert.match(one.text, /email 1 of at most 12/);
  assert.match(one.text, /remove that provider's key/);
  const two = paidCallEmail(paidFindings([...many(2), ...many(2, { app: "LOKI" })]), 4);
  assert.match(two.subject, /2 kinds/);
  assert.match(two.text, /email 5 of at most 12/);
  assert.match(blindEmail("x").subject, /cannot read/);
  assert.match(blindEmail("no directory").text, /no directory/);
}

console.log("paid-call-watch: ok");
