/**
 * An item is live only when it was seen working on the live site (R49), one
 * that breaks goes back to open work (R52), and the control view sorts it (R55).
 * Run: npx tsx scripts/test/live-check-rules.ts
 */
import assert from "node:assert/strict";
import { controlView } from "../../src/lib/live-check/control";
import {
  dueForCheck,
  liveSteps,
  withLiveCheck,
  type LiveCheck,
} from "../../src/lib/live-check/rules";
import type { PrdPageData, PrdPageItem } from "../../src/lib/prd/page-data";
import { workNow } from "../../src/lib/status/work-now";

// ── What a browser can check, from the item's own words ─────────────────────
const site = "https://shop.example/en";
const steps = (tests: string) => liveSteps({ tests, body: null }, site);
assert.deepEqual(steps('Open /pricing: it shows "Start free" and "Ask us".'), [
  { url: "https://shop.example/pricing", expect: ["Start free", "Ask us"] },
]);
assert.deepEqual(steps("The page feels faster on a phone."), [], "nothing is guessed");
assert.deepEqual(steps('/pricing does not show "Old price"'), [], "an absence is not a sight");
assert.deepEqual(liveSteps({ tests: '/a shows "Hello"', body: null }, "javascript:1"), []);
assert.deepEqual(
  steps('//evil.example/x shows "Hello"').every((s) => s.url.startsWith("https://shop.example/")),
  true,
  "only pages of the project's own site",
);

// ── What a check does to a status ───────────────────────────────────────────
const at = (h: number) => new Date(Date.UTC(2026, 11, 20, h)).toISOString();
const check = (over: Partial<LiveCheck> = {}): LiveCheck => ({
  id: "c",
  item: "R1",
  ok: true,
  seenBy: "loki",
  notes: [],
  commit: "abc",
  pictures: [],
  at: at(12),
  ...over,
});
const item = {
  id: "R1",
  title: "Prices",
  status: "live",
  chips: [
    { kind: "tests", label: "Tests pass", met: true },
    { kind: "live", label: "In the production build", met: true },
  ],
  reason: "",
  session: null,
  pullRequest: { mergedAt: at(10), mergeCommit: "abc" },
  tests: null,
  body: null,
} as unknown as PrdPageItem;

assert.equal(withLiveCheck(item, []).status, "verified", "deployed is not seen working");
assert.equal(withLiveCheck(item, [check()]).status, "live");
const broke = withLiveCheck(item, [
  check({ ok: false, notes: ["/pricing did not load."], at: at(14) }),
  check(),
]);
assert.equal(broke.brokenLive, true, "marked, so its page and the queue say the same");
assert.equal(withLiveCheck(broke, []).brokenLive, true, "read twice it stays broken");
assert.equal(broke.status, "not-started");
assert.match(broke.reason, /worked before and is broken now: \/pricing did not load/);
assert.equal(
  withLiveCheck(item, [check({ ok: false, at: at(9) })]).status,
  "verified",
  "a failure from before the merge says nothing about it",
);
const open = { ...item, status: "not-started" } as PrdPageItem;
assert.equal(withLiveCheck(open, [check()]), open, "a check never finishes unbuilt work");

// ── When Loki looks again ───────────────────────────────────────────────────
const due = { inProduction: true, commit: "abc", steps: [{ url: "u", expect: ["x"] }] };
const noon = Date.parse(at(12));
assert.equal(dueForCheck(due, null, noon), true);
assert.equal(dueForCheck({ ...due, inProduction: false }, null, noon), false);
assert.equal(dueForCheck({ ...due, steps: [] }, null, noon), false);
assert.equal(dueForCheck(due, check(), noon + 60 * 60_000), false);
assert.equal(dueForCheck(due, check({ commit: "old" }), noon + 1), true, "a new version");
assert.equal(dueForCheck(due, check(), noon + 25 * 60 * 60_000), true, "a day later");

// ── The control view ────────────────────────────────────────────────────────
const second = { ...item, id: "R2", title: "Shop" };
const view = controlView({
  keys: ["shop"],
  work: workNow(null),
  inbox: [
    { id: "a", group: "x", who: "Shop", text: "t", at: at(1), action: "Open", href: "/a" },
    { id: "b", group: "x", who: "Other", text: "t", at: at(1), action: "Open", href: "/b" },
    // Loki about the account, on a project that is called Loki too.
    { id: "c", who: "Shop", account: true, text: "t", at: at(1), action: "Open", href: "/c" },
  ] as unknown as Parameters<typeof controlView>[0]["inbox"],
  plan: { phases: [{ items: [item, second, open] }], queue: [] } as unknown as PrdPageData,
  checks: [check({ ok: false, notes: ["Broken."], at: at(13) }), check({ item: "R2" })],
});
assert.deepEqual(
  view.waiting.map((i) => i.id),
  ["a"],
);
assert.deepEqual(
  view.broken.map((d) => d.item.id),
  ["R1"],
);
assert.deepEqual(
  view.done.map((d) => d.item.id),
  ["R2"],
);
console.log("✓ live checks: seen working or not live; broken again is open work");
