// The Business area's first screen as facts (lib/admin/overview; redesign PRD
// 9.2, R16): figures with their sources, "Now" cards from facts only. Pure.
import assert from "node:assert/strict";
import { buildExport, type AdminMetricsFacts } from "../../src/lib/admin-metrics/export";
import { businessFigures, nowCards } from "../../src/lib/admin/overview";

const facts = (over: Partial<AdminMetricsFacts> = {}): AdminMetricsFacts => ({
  now: new Date("2026-12-11T00:00:00Z"),
  from: new Date("2026-11-11T00:00:00Z"),
  to: new Date("2026-12-11T00:00:00Z"),
  active: { d1: 2, d7: 5, d30: 9 },
  signups: 4,
  signupsPaying: 0,
  customersByPlan: {},
  mrrGross: 0,
  currency: "CHF",
  callsByProvider: null,
  ...over,
});

// Four figures, each with where it comes from.
const figures = businessFigures(
  buildExport(facts({ customersByPlan: { pro: 2, team: 1 }, mrrGross: 170 })),
);
assert.deepEqual(
  figures.map((f) => [f.label, f.value, f.known]),
  [
    ["Active in 30 days", "9", true],
    ["Sign-ups in 30 days", "4", true],
    ["Paying accounts", "3", true],
    ["Monthly revenue", "CHF 170", true],
  ],
);
for (const f of figures) assert.ok(f.source.length > 20, `${f.label} says where it comes from`);

// What could not be read is said as that, never as zero.
const blind = businessFigures(
  buildExport(facts({ active: null, signups: null, customersByPlan: null, mrrGross: null })),
);
assert.deepEqual(
  blind.map((f) => [f.value, f.known]),
  [
    ["Not recorded", false],
    ["Not recorded", false],
    ["Not recorded", false],
    ["Not live yet", false],
  ],
);
// A real zero is a zero: nobody pays is "0", not "Not recorded".
assert.equal(businessFigures(buildExport(facts()))[2]!.value, "0");

// The "Now" cards: paused sign-ups first, with the waitlist's own numbers.
const cards = nowCards({
  metrics: buildExport(facts()),
  signupsOpen: false,
  waitlist: { waiting: 7, confirmed: 5 },
  finance: { state: "not-set" },
});
assert.deepEqual(
  cards.map((c) => [c.id, c.status]),
  [
    ["signups-paused", "Decide"],
    ["no-paying", "Watch"],
    ["activity", "On track"],
    ["financial-model", "Decide"],
  ],
);
assert.equal(
  cards[0]!.why,
  "Nobody new can make an account. 5 people have confirmed a place on the waitlist, 2 more have not confirmed yet.",
);
assert.ok(cards.length <= 5);
// Each card has at most one next step.
for (const c of cards) assert.ok(c.next === null || (c.next.label && c.next.href));

// Sign-ups open: no card about them. Someone pays: said, with the figure.
const open = nowCards({
  metrics: buildExport(facts({ customersByPlan: { pro: 1 }, mrrGross: 40 })),
  signupsOpen: true,
  waitlist: null,
  finance: { state: "ready", checks: [{ ok: true }] },
});
assert.ok(!open.some((c) => c.id === "signups-paused"));
const paying = open.find((c) => c.id === "paying")!;
assert.equal(paying.title, "1 account pays");
assert.equal(paying.why, "Their plans come to CHF 40 a month before fees.");
// A fact that could not be read makes no card: no "0 accounts were active".
const unread = nowCards({
  metrics: buildExport(facts({ active: null, signups: null, customersByPlan: null })),
  signupsOpen: true,
  waitlist: null,
  finance: { state: "ready", checks: [{ ok: true }] },
});
assert.deepEqual(
  unread.map((c) => c.id),
  [],
);
// The waitlist could not be read: said, not counted as empty.
assert.match(
  nowCards({
    metrics: buildExport(facts()),
    signupsOpen: false,
    waitlist: null,
    finance: { state: "not-set" },
  })[0]!.why,
  /could not be read/,
);
// The model: no inputs, wrong inputs, a failing check; all well is no card.
const model = (finance: Parameters<typeof nowCards>[0]["finance"]) =>
  nowCards({ metrics: buildExport(facts()), signupsOpen: true, waitlist: null, finance }).find(
    (c) => c.id === "financial-model",
  );
assert.match(model({ state: "not-set" })!.title, /no inputs/);
assert.match(model({ state: "unusable" })!.title, /could not be used/);
assert.match(model({ state: "ready", checks: [{ ok: false }, { ok: true }] })!.title, /A check/);
assert.equal(model({ state: "ready", checks: [{ ok: true }] }), undefined);
console.log("business-overview: ok");
