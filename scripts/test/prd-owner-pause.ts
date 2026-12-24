// The owner pauses a PRD build and says go on (lib/prd-build/owner-pause,
// lib/prd/controls; redesign PRD 0A.5, item R5.3). The pause is recorded on
// the build, and the watchdog leaves a paused build alone.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildRunInTab,
  buildRunsOfPrd,
  markGoOn,
  markPausedByOwner,
} from "../../src/lib/prd-build/owner-pause";
import { planPrdWatch } from "../../src/lib/prd-build/watch-run";
import { GO_ON_NOTE, PAUSE_NOTE } from "../../src/lib/prd/controls";
import { PAUSED_BY_OWNER, sessionsFromRuns } from "../../src/lib/prd/sessions";

const now = Date.parse("2026-12-11T03:00:00Z");
const MIN = 60_000;
const mark = { slug: "loki-redesign", tab: "Loki~Build", item: "R12" };

// ── The mark ────────────────────────────────────────────────────────────────
const planned = {
  ...mark,
  nextAt: now + 5 * MIN,
  nextWhy: "R12: resuming in 5 min",
  toldOwnerAt: now,
};
const paused = markPausedByOwner(planned, now);
assert.deepEqual(paused, {
  ...mark,
  pausedByOwnerAt: now,
  nextAt: null,
  nextWhy: null,
  toldOwnerAt: null,
});
assert.equal(markGoOn(paused).pausedByOwnerAt, null);

// ── Which run is a tab's build: by tab, whatever its case; only a PRD build ─
const runs = [
  { id: "a", payload: null },
  { id: "b", payload: { prdBuild: { ...mark, tab: "other" } } },
  { id: "c", payload: { prdBuild: mark } },
];
assert.equal(buildRunInTab(runs, "loki~build")?.id, "c");
assert.equal(buildRunInTab(runs, " Loki~Build ")?.id, "c");
assert.equal(buildRunInTab(runs, "nothing"), null);
// "Pause the whole build": every open build of that plan, in that project only.
const several = [
  ...runs,
  { id: "d", payload: { prdBuild: { ...mark, tab: "Loki" } } },
  { id: "e", payload: { prdBuild: { ...mark, slug: "another", tab: "Loki~3" } } },
];
assert.deepEqual(
  buildRunsOfPrd(several, "loki-redesign", "loki").map((r) => r.id),
  ["c", "d"],
);

// ── The watchdog: a build that went quiet 40 minutes ago ────────────────────
const quiet = (m: typeof mark & { pausedByOwnerAt?: number | null }) =>
  planPrdWatch({
    run: {
      runId: "c",
      mark: m,
      startedAt: now - 120 * MIN,
      lastProgressAt: now - 40 * MIN,
      aiTool: "claude",
      model: null,
      machine: "Loki Cloud",
    },
    session: { live: true, waiting: false, lastOutputAt: now - 40 * MIN },
    machineOn: true,
    now,
  });
// Not paused: it is a stall, and something is planned for it.
assert.notEqual(quiet(mark).kind, "none");
// Paused by its owner: left alone, however long it is quiet.
assert.deepEqual(quiet(paused), { kind: "none", clearPlan: false });
// Go on: it is watched again.
assert.notEqual(quiet(markGoOn(paused)).kind, "none");

// ── The page: a paused build is held, and says who paused it ────────────────
const [session] = sessionsFromRuns(
  [
    {
      adapter: "claude",
      startedAt: new Date(now - 60 * MIN),
      payload: { prdBuild: paused, lastProgressAt: new Date(now - MIN).toISOString() },
    },
  ] as never,
  {
    slug: "loki-redesign",
    aiToolNames: { claude: "Claude Code" },
    machineName: () => "Loki Cloud",
    now,
    workingWindowMs: 10 * MIN,
  },
);
assert.equal(session!.state, "held", "held even though it reported a minute ago");
assert.equal(session!.heldReason, PAUSED_BY_OWNER);

// ── What the session is told ────────────────────────────────────────────────
assert.match(PAUSE_NOTE, /^The owner pauses this build\. Finish the step you are on, commit it/);
assert.match(
  PAUSE_NOTE,
  /do not start another step or another item until the owner says to go on\.$/,
);
assert.match(GO_ON_NOTE, /Check the PRD's version line first/);

// ── The order: the record first, the words second ───────────────────────────
const controls = fs.readFileSync("src/components/prd/PrdSessionControls.tsx", "utf8");
const record = controls.indexOf('postJson("/api/control/prd-build"');
const tell = controls.indexOf("await send(pause ? PAUSE_NOTE : GO_ON_NOTE");
assert.ok(record > 0 && tell > record, "the pause is recorded before the session is told");
assert.match(
  controls,
  /if \(!res\.ok\) \{[\s\S]*?return setState\(\{ kind: "failed"/,
  "nothing is sent when the record fails",
);
// The route changes only the person's own builds.
const route = fs.readFileSync("src/app/api/control/prd-build/route.ts", "utf8");
assert.match(route, /filter\(\(run\) => run\.userId === userId\)/);
console.log("prd-owner-pause: ok");
