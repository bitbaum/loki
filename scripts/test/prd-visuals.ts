// The PRD page's visual aids (lib/prd/visuals; redesign PRD 9A.1, item R5.1):
// each answers one question from the page's own data, with the same thing in
// words. Pure.
import assert from "node:assert/strict";
import {
  aiToolsOnPage,
  buildTimeline,
  dependencyView,
  holding,
  machineMap,
} from "../../src/lib/prd/visuals";

const now = Date.parse("2026-12-11T09:00:00Z"); // 10:00 in Zurich
const iso = (h: number) => new Date(now - h * 3_600_000).toISOString();
const session = (over: Record<string, unknown>) => ({
  itemId: "",
  tab: "t",
  state: "working",
  heldReason: null,
  aiTool: "Claude Code",
  model: null,
  machine: "g-latitudee7470",
  lastProgressAt: iso(1),
  claimedDone: false,
  ...over,
});
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Item ${id}`,
  status: "not-started",
  session: null,
  pullRequest: null,
  body: null,
  stop: null,
  ...over,
});
const merged = (number: number, at: string) => ({
  number,
  title: "",
  branch: "b",
  base: "next",
  state: "merged",
  draft: false,
  mergeCommit: "abc",
  mergedAt: at,
  url: null,
});
const items = [
  item("R1", { status: "verified", pullRequest: merged(1801, iso(3)) }),
  item("R5", { status: "verified", pullRequest: merged(1801, iso(3)) }),
  item("R7", { status: "in-progress", session: session({}) }),
  item("R8", {
    status: "in-progress",
    session: session({
      aiTool: "Grok",
      machine: "Loki Cloud",
      state: "idle",
      lastProgressAt: iso(30),
    }),
  }),
  item("R9", {
    status: "held",
    session: session({ machine: null, state: "held", lastProgressAt: null }),
  }),
  item("R10", {
    status: "built",
    session: session({ state: "ended", lastProgressAt: iso(2) }),
    body: "Needs R0.3 and the status model (R1).",
  }),
  item("R0.3", { status: "in-progress" }),
  item("R12", {
    body: "Built on R1 and R12.1. Waits for R0.3.",
    stop: "migrations need G's yes (R12.1)",
  }),
  item("R12.1", { status: "built" }),
  item("R13", { body: "Reads R12 itself: R13." }),
] as never[];

// ── Which machine runs which session? ───────────────────────────────────────
{
  const map = machineMap(items);
  assert.deepEqual(
    map.rows.map((r) => [r.machine, r.sessions.map((s) => `${s.itemId}:${s.state}`)]),
    [
      ["g-latitudee7470", ["R7:working"]],
      ["Loki Cloud", ["R8:idle"]],
      // Not recorded is said, never filled in; a session that ended is not on the map.
      [null, ["R9:held"]],
    ],
  );
  assert.equal(
    map.text,
    "g-latitudee7470: R7 (Claude Code, working). Loki Cloud: R8 (Grok, idle). Machine not recorded: R9 (Claude Code, held).",
  );
  assert.equal(machineMap([item("R1")] as never[]).text, "No session is open on any item.");
}
assert.deepEqual(aiToolsOnPage(items), ["Claude Code", "Grok"]);

// ── What happened today? ────────────────────────────────────────────────────
{
  const reports = [
    { tab: "a", updatedAt: iso(0.5), state: "working", claims: ["R7"], workingOn: ["R8", "R7"] },
    { tab: "b", updatedAt: iso(40), state: "ended", claims: [], workingOn: [] },
    { tab: "c", updatedAt: null, state: "idle", claims: [], workingOn: [] },
  ] as never[];
  const line = buildTimeline({ items, reports, now });
  assert.deepEqual(
    line.entries.map((e) => `${e.kind}:${e.itemIds.join("+")}`),
    // Newest first. A session that ended today still made progress today.
    // One line for the merged change, naming both items. R8's progress was
    // yesterday; the report of 40 hours ago is not today's.
    ["report:R8+R7", "progress:R7", "progress:R10", "merged:R1+R5"],
  );
  assert.equal(line.entries[3]!.text, "#1801 merged into next: R1, R5");
  assert.equal(line.entries[1]!.text, "R7: last progress by Claude Code on g-latitudee7470");
  assert.match(
    line.text,
    /^4 recorded today, newest first: A session wrote its report, naming R8, R7\./,
  );
  // The day is the owner's: 23:30 UTC yesterday is already today in Zurich.
  const late = buildTimeline({
    items: [
      item("R1", { status: "verified", pullRequest: merged(7, "2026-12-10T23:30:00Z") }),
    ] as never[],
    reports: [],
    now,
  });
  assert.equal(late.entries.length, 1);
  // A time in the future is not something that happened.
  const future = buildTimeline({
    items: [
      item("R1", { pullRequest: merged(8, new Date(now + 60_000).toISOString()) }),
    ] as never[],
    reports: [],
    now,
  });
  assert.equal(future.text, "Nothing is recorded for today yet.");
}

// ── What is holding an item? ────────────────────────────────────────────────
{
  const view = dependencyView(items);
  assert.deepEqual(
    view.rows.map((r) => [r.id, r.waitsOn.map((w) => `${w.id}:${w.status}`)]),
    [
      // R1 is verified, so it holds nothing. R12.1 is named twice, listed once.
      ["R12", ["R12.1:built", "R0.3:in-progress"]],
      ["R10", ["R0.3:in-progress"]],
      // An item never waits on itself.
      ["R13", ["R12:not-started"]],
    ],
  );
  assert.equal(view.text, "R12 names R12.1, R0.3. R10 names R0.3. R13 names R12.");
  assert.deepEqual(
    holding(items, "R12").map((w) => w.id),
    ["R12.1", "R0.3"],
  );
  assert.deepEqual(holding(items, "R7"), []);
  assert.equal(
    dependencyView([item("R1", { status: "verified", body: "after R2" }), item("R2")] as never[])
      .text,
    "No unverified item names another unverified item.",
  );
}
console.log("prd-visuals: ok");
