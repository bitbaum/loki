/**
 * "What's going on?" in full (R68): every line comes from a recorded fact, and
 * "while you were away" counts from the last visit.
 *
 *   npx tsx scripts/test/session-going-on.ts
 */
import assert from "node:assert/strict";
import type { PrdPageItem } from "@/lib/prd/page-data";
import { orderQueue } from "@/lib/prd/queue";
import { buildGoingOn, goingOnSince, type GoingOnRun } from "@/lib/session-going-on";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { lastVisitEnd, markSessionSeen, VISIT_GAP_MS } from "@/lib/session-visit";

const MIN = 60_000;
const now = Date.parse("2026-12-24T10:00:00Z");
const ago = (m: number) => new Date(now - m * MIN).toISOString();
const row = (over: Partial<SessionIndexRow>) =>
  ({
    id: "cloud:shop",
    tab: "shop",
    projectKey: "shop",
    machine: "cloud",
    folder: "/home/box/shop",
    provider: "codex",
    providerName: "Codex",
    liveness: "live_pty",
    state: "working",
    waitingReason: null,
    title: "Fix the opening hours",
    model: null,
    prdItem: "R2",
    activity: { startedAt: null, lastActivityAt: now - 12 * MIN, lastAction: null, stalled: true },
    ...over,
  }) as unknown as SessionIndexRow;
const item = (id: string, status: string, body = "") =>
  ({
    id,
    title: `Item ${id}`,
    status,
    body,
    phase: "1",
    track: "build",
    stop: null,
    order: Number(id.slice(1)),
  }) as unknown as PrdPageItem;
const items = [
  item("R1", "live"),
  item("R2", "in-progress"),
  item("R3", "not-started", "needs R2"),
  item("R4", "not-started"),
];
const plan = {
  slug: "opening",
  title: "Opening",
  phases: [{ key: "1", label: "Phase 1", items, verified: 1 }],
  queue: orderQueue(items),
};
const run = (over: Partial<GoingOnRun>): GoingOnRun => ({
  id: "r",
  title: "Fix the list",
  finishedAt: ago(20),
  outcome: "success",
  work: null,
  ...over,
});
const build = (over: Partial<Parameters<typeof buildGoingOn>[0]> = {}) =>
  buildGoingOn({
    session: row({}),
    sessions: [row({}), row({ id: "local:bar", projectKey: "bar", machine: "local" })],
    projectTitle: (k) => k.toUpperCase(),
    machineName: "Loki Cloud",
    runs: [
      run({}),
      run({ title: "Old", finishedAt: ago(90) }),
      run({ title: "Still on", finishedAt: null }),
      run({
        title: "Ship it",
        finishedAt: ago(5),
        outcome: "error",
        work: { text: "Change #7 is open", url: "https://github.com/x/y/pull/7" },
      }),
    ],
    plan: { data: plan, projectId: "p1" },
    ownNext: "run the tests",
    needs: [],
    unread: [],
    since: { at: now - 40 * MIN, visit: true },
    now,
    ...over,
  });

const g = build();
assert.match(g.name, /Fix the opening hours/);
assert.deepEqual(
  g.away.map((l) => [l.text, l.href]),
  [
    ["Ship it: failed. Change #7 is open.", "https://github.com/x/y/pull/7"],
    ["Fix the list: finished.", "/activity?window=week&project=shop"],
  ],
  "only what ended since the last visit, newest first",
);
assert.match(g.fits!.text, /^R2 Item R2\. Phase 1\. 1 of 4 items of Opening are proven\.$/);
assert.equal(g.fits!.href, "/projects/p1?prd=opening#prd");
assert.equal(g.why, "Blocks R3.");
assert.match(g.next[0]!.text, /^R4 Item R4\./, "R3 waits for the item at work");
assert.equal(g.next[1]!.text, "Also at work now: BAR.");
assert.deepEqual(g.health[0], { label: "Stalled", value: "Quiet for 12 minutes" });
assert.ok(!g.health.some((h) => h.value === ""), "what is not reported has no line");

// No plan: the session's own word, said as its word; and no reason is made up.
const plain = build({ plan: null, session: row({ prdItem: null }) });
assert.equal(plain.fits, null);
assert.equal(plain.why, null);
assert.equal(plain.next[0]!.text, "The session says: run the tests");
// Two sessions in one folder are said.
const shared = build({ sessions: [row({}), row({ id: "cloud:shop~2", tab: "shop~2" })] });
assert.equal(
  shared.health.find((h) => h.label === "Folder")?.value,
  "2 sessions work in the same folder",
);
assert.equal(build({ runs: Array.from({ length: 9 }, () => run({})) }).awayMore, 3);

// The last visit: a look every minute is one visit; a gap ends it.
const kept = new Map<string, string>();
const store = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
};
markSessionSeen(store, "cloud:shop", now);
assert.equal(lastVisitEnd(store, "cloud:shop"), null, "a first visit has none before it");
markSessionSeen(store, "cloud:shop", now + MIN);
const back = now + MIN + VISIT_GAP_MS;
markSessionSeen(store, "cloud:shop", back);
markSessionSeen(store, "cloud:shop", back + MIN);
assert.equal(lastVisitEnd(store, "cloud:shop"), now + MIN);
assert.deepEqual(goingOnSince(null, now), { at: now - 24 * 60 * MIN, visit: false });
assert.equal(goingOnSince(now + 5, now).visit, false);
assert.equal(goingOnSince(1, now).at, now - 7 * 24 * 60 * MIN);
console.log("session-going-on: ok");
