// What a public profile may say about someone's work (lib/profile-shipping;
// redesign PRD 6.9.1, R24): counted, never typed, public projects only. Pure.
import assert from "node:assert/strict";
import { publicRunsOnly, shippingStats, shippingWords } from "../../src/lib/profile-shipping";

const now = new Date("2026-12-11T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3_600_000);

// A run on a project that is not public is never on a public page.
const runs = [
  { id: "1", projectKey: "loki" },
  { id: "2", projectKey: "Client-Site" },
  { id: "3", projectKey: "LOKI" },
  { id: "4", projectKey: "heidi" },
];
assert.deepEqual(
  publicRunsOnly(runs, ["Loki", "heidi"]).map((r) => r.id),
  ["1", "3", "4"],
);
assert.deepEqual(publicRunsOnly(runs, []), [], "no public project: nothing is shown");

// Counted from when work finished.
const stats = shippingStats({
  now,
  shippedAt: [
    daysAgo(0.5),
    daysAgo(3),
    daysAgo(6.9), // the week ending now: 3
    daysAgo(8), // one week back: 1
    daysAgo(29), // inside 30 days
    daysAgo(31), // outside 30 days, inside 12 weeks
    daysAgo(83.9), // the oldest of the 12 weeks
    daysAgo(85), // older than 12 weeks: not on the chart
    new Date(now.getTime() + 3_600_000), // in the future: left out
    new Date("nonsense"), // unreadable: left out
  ],
});
assert.equal(stats.shipped30, 5);
assert.equal(stats.weeks.length, 12);
assert.equal(stats.weeks[11], 3, "the newest week is last");
assert.equal(stats.weeks[10], 1);
assert.equal(stats.weeks[0], 1, "the oldest week is first");
assert.equal(
  stats.weeks.reduce((n, w) => n + w, 0),
  7,
);
assert.equal(stats.peak, 3);
assert.equal(
  shippingWords(stats),
  "7 changes shipped in the last 12 weeks, in 4 of them; most in one week: 3.", // days 29 and 31 fall in one week
);

// Nothing shipped: said, and the chart has no scale to invent.
const none = shippingStats({ now, shippedAt: [] });
assert.deepEqual(none, { shipped30: 0, weeks: Array(12).fill(0), peak: 0 });
assert.equal(shippingWords(none), "Nothing shipped in the last 12 weeks.");
assert.equal(
  shippingWords(shippingStats({ now, shippedAt: [daysAgo(1)] })),
  "1 change shipped in the last 12 weeks, in 1 of them; most in one week: 1.",
);
console.log("profile-shipping: ok");
