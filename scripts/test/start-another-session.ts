/**
 * Start another session on a project that already has one, including a
 * stopped lane (`loki~12d228a6`). Reproduces the 21 Dec 2026 hang: POST
 * /api/agent/launch answered 200, the page sat on "Opening the session…",
 * and the runner claimed only peek_start and peek_stop.
 *
 * Run: npx tsx scripts/test/start-another-session.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextLaneTab, nextSessionTab, runLaneOfTab } from "@/lib/run-tab";
import { LAUNCH_START_MS, LAUNCH_UNCLAIMED_MS, launchWaitView } from "@/lib/launch-wait";
import { claimableTypes, holdsNewWork } from "@/lib/runner-update-hold";
import { FLEET_RUNNER_COMMAND_TYPES } from "@/lib/pending-command-contract";
import type { DispatchLiveView } from "@/lib/dispatch-status";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const STOPPED = "loki~12d228a6";
const LIVE = "loki";
const RUN = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

const queued: DispatchLiveView = {
  status: "queued",
  label: "Queued",
  detail: "waiting for a computer to pick it up",
  tone: "neutral",
  terminal: false,
  claimed: false,
};

console.log("start-another-session:");

check("Start another session mints a new loki~ lane beside the live session", () => {
  const tab = nextLaneTab([LIVE, STOPPED], "loki", RUN, [LIVE]);
  assert.ok(tab, "no tab");
  assert.equal(runLaneOfTab(tab!)?.project, "loki");
  assert.notEqual(tab, LIVE);
  assert.notEqual(tab, STOPPED);
  assert.match(tab!, /^loki~[0-9a-f]{8}$/);
});

check(
  "nextSessionTab would have reused the base tab when only the stopped lane was listed as open",
  () => {
    // The 21 Dec dialog said Loki already had a session. If that session was
    // the lane, nextSessionTab handed back "loki" — not a new lane.
    assert.equal(nextSessionTab([STOPPED], "loki", RUN), "loki");
    const lane = nextLaneTab([STOPPED], "loki", RUN, [STOPPED]);
    assert.notEqual(lane, "loki");
    assert.notEqual(lane, STOPPED);
  },
);

check("a current runner is handed launch_agent; hold never drops it", () => {
  assert.equal(holdsNewWork("launch_agent"), false);
  assert.equal(holdsNewWork("peek_start"), false);
  const claimed = claimableTypes([...FLEET_RUNNER_COMMAND_TYPES], true);
  assert.ok(
    claimed.includes("launch_agent"),
    "held launch_agent while the runner was current or behind",
  );
  assert.ok(claimed.includes("peek_start"));
});

check("the opening screen does not wait forever when nobody claims the launch", () => {
  const still = launchWaitView({ elapsedMs: 5_000, status: queued, tabOpen: false });
  assert.equal(still.kind, "waiting");
  const timed = launchWaitView({
    elapsedMs: LAUNCH_UNCLAIMED_MS,
    status: queued,
    tabOpen: false,
  });
  assert.equal(timed.kind, "failed");
  assert.match(timed.line, /No runner picked this session up/);
  assert.equal(timed.cancelUnclaimed, true);
});

check("a runner refusal is said in the runner's words, with no cancel of a claimed row", () => {
  const refused = launchWaitView({
    elapsedMs: 3_000,
    status: {
      status: "failed",
      label: "Couldn't start",
      detail: "Cursor is signed out on the builder, so nothing ran.",
      tone: "negative",
      terminal: true,
      claimed: true,
    },
    tabOpen: false,
  });
  assert.equal(refused.kind, "failed");
  assert.match(refused.line, /Cursor is signed out/);
  assert.equal(refused.cancelUnclaimed, false);
});

check("a claimed launch that never opens the tab says the tool failed to start", () => {
  const hung = launchWaitView({
    elapsedMs: LAUNCH_START_MS,
    status: {
      status: "working",
      label: "Agent picked up, working",
      detail: "running your prompt now",
      tone: "positive",
      terminal: false,
      claimed: true,
    },
    tabOpen: false,
  });
  assert.equal(hung.kind, "failed");
  assert.match(hung.line, /tool failed to start/);
  assert.equal(hung.cancelUnclaimed, false);
  // A held start says its place in line (R32), and nothing ahead is not said.
  const held = (position: number) =>
    launchWaitView({
      elapsedMs: 60_000,
      status: { ...queued, held: { code: "builder-full", line: "No free place.", position } },
      tabOpen: false,
    }).line;
  assert.equal(held(1), "No free place.");
  assert.equal(held(2), "No free place. 1 start is ahead of it.");
  assert.equal(held(4), "No free place. 3 starts are ahead of it.");
});

check("the launch route, opening screen, and cancel path are wired", () => {
  const launch = readFileSync("src/components/terminal/TerminalLaunch.tsx", "utf8");
  assert.match(launch, /nextLaneTab\(/, "Start another still uses nextSessionTab");
  const pending = readFileSync("src/components/terminal/terminal-attachment.tsx", "utf8");
  assert.match(pending, /launchWaitView\(/, "opening screen still ignores the wait");
  assert.match(pending, /\/cancel/, "unclaimed launch is not cancelled");
  const route = readFileSync("src/app/api/control/commands/[id]/cancel/route.ts", "utf8");
  assert.match(route, /cancelUnclaimedLaunch/, "cancel route missing");
});

console.log(`start-another-session: ${n} checks`);
