// The signed-in home says one next action, and says PRD progress truthfully
// (redesign PRD R134-13.2).
import assert from "node:assert/strict";
import { nextAction } from "../../src/lib/loki/next-action";
import { prdLine, prdPercent, type ProjectProgress } from "../../src/lib/prd/progress";
import { sessionsNow } from "../../src/lib/project-sessions";

const planned: ProjectProgress = {
  id: "p1",
  name: "Bakery",
  prd: { done: 3, verified: 1, total: 12, next: "R4 Opening hours" },
};
const none: ProjectProgress = { id: "p2", name: "Shop", prd: "none" };
const unread: ProjectProgress = { id: "p3", name: "Cafe", prd: "unread" };
const asking = { project: "Bakery", name: "Fix the menu", state: "Asking you", href: "/t/1" };
const decision = { who: "Shop", text: "Send the link", action: "Review", href: "/inbox/approvals" };

const order = [
  nextAction({ asking, decision, projects: [planned] })?.href,
  nextAction({ asking: { ...asking, href: null }, decision, projects: [planned] })?.href,
  nextAction({ asking: null, decision: null, projects: [none, planned] })?.href,
  nextAction({ asking: null, decision: null, projects: [unread, none] })?.href,
  nextAction({ asking: null, decision: null, projects: [] })?.href,
];
assert.deepEqual(order, [
  "/t/1",
  "/inbox/approvals",
  "/projects/p1#prd",
  "/projects/p2#prd",
  "/projects?new=1",
]);
// Not known is not "no projects", and an unread PRD is not "no PRD".
assert.equal(nextAction({ asking: null, decision: null, projects: null }), null);
assert.equal(nextAction({ asking: null, decision: null, projects: [unread] }), null);

assert.equal(prdLine(planned.prd), "3 built, 1 verified of 12. Next: R4 Opening hours");
assert.match(prdLine("unread"), /could not be read/);
assert.equal(prdPercent({ done: 3, verified: 0, total: 12, next: null }), 25);
assert.equal(prdPercent({ done: 0, verified: 0, total: 0, next: null }), 0);

// Only what is open and at work, asking, or stalled; asking and stalled first.
const now = Date.parse("2026-12-22T12:00:00Z");
const base = {
  tab: "bakery",
  projectKey: "bakery",
  machine: "cloud",
  provider: "claude",
  model: null,
  liveness: "live_pty" as const,
  lastActivityAt: new Date(now - 60_000).toISOString(),
  stopped: null,
  openUrl: "/terminal?tab=bakery",
};
const rows = sessionsNow({
  sessions: [
    { ...base, id: "a", title: "Working one", state: "working" },
    { ...base, id: "b", title: "Asks", state: "waiting" },
    { ...base, id: "c", title: "Open and idle", state: "idle" },
    { ...base, id: "d", title: "Over", state: "working", liveness: "ended" },
    {
      ...base,
      id: "e",
      title: "Quiet",
      state: "working",
      activity: { startedAt: null, lastActivityAt: now - 900_000, lastAction: null, stalled: true },
    },
  ],
  machineNames: {},
  now,
});
assert.deepEqual(
  rows.map((r) => [r.id, r.state]),
  [
    ["b", "Asking you"],
    ["e", "Stalled"],
    ["a", "Working"],
  ],
);
assert.equal(rows[0]!.project, "bakery");
console.log("loki-home: ok");
