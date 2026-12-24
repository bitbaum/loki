/**
 * Admission control for agent lanes (lib/agent-execution/lane-admission):
 * counted from podman's own state, gated on free memory, and a container
 * that will not stop holds new starts instead of being forgotten.
 * Pure: podman and /proc/meminfo are fixtures.
 */
import assert from "node:assert/strict";
import {
  LANE_LIVE_QUIET_MS,
  laneOccupancy,
  LANE_MIN_AVAILABLE_BYTES,
  admitLane,
  largestHolder,
  laneLimits,
  laneMemoryLimits,
  laneRefusal,
  reconcileLanes,
  parseMeminfo,
  parseMemoryPressure,
  parsePodmanPs,
  trackStopping,
  type LaneContainer,
} from "../../src/lib/agent-execution/lane-admission";
import { builderSlotWaitLine, parseLaneHold, withOwnPlaces } from "../../src/lib/execution-status";
import { HOME_TAB } from "../../src/lib/home-terminal";
import { QUIET_COMMAND_MAX_MS } from "../../src/lib/run-progress";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

const NOW = Date.parse("2026-12-06T18:00:00Z");
const GiB = 1024 ** 3;
const roomy = { availableBytes: 8 * GiB, swapUsed: 0.1 };
const limits = { workingMax: 2, liveMax: 3 };
/** Sessions that print right now. */
const busySessions = { lastOutputAt: () => NOW, kept: () => false };
const unknownSessions = { lastOutputAt: () => null, kept: () => false };
const lane = (name: string, state: LaneContainer["state"]): LaneContainer => ({
  name,
  id: name,
  state,
  startedAt: NOW - 3_600_000,
  tab: null,
});

check("memory settings control admission and name the measured limit", () => {
  const memoryLimits = laneMemoryLimits({
    LOKI_LANE_MIN_MEMORY_MB: "4096",
  });
  const verdict = admitLane({
    lanes: [],
    stoppingSince: new Map(),
    session: unknownSessions,
    memory: { availableBytes: 3 * GiB, swapUsed: 0 },
    now: NOW,
    limits,
    memoryLimits,
  });
  assert.equal(!verdict.admit && verdict.reason, "low-memory");
  assert.match(!verdict.admit ? verdict.detail : "", /needs 4\.0 GiB/);
});

// podman 5's `ps -a --format json`, trimmed to what is read.
const PS = JSON.stringify([
  {
    Id: "a1",
    Names: ["fc-ws-0123456789abcdef01234567-a1b2c3"],
    State: "running",
    StartedAt: 1796580000,
    Labels: { "loki.tab": "runner:orangecat~1a2b3c4d" },
  },
  {
    Id: "b2",
    Names: ["fc-ws-89abcdef0123456789abcdef-d4e5f6"],
    State: "stopping",
    StartedAt: 1796570000,
  },
  { Id: "c3", Names: ["fc-ws-fedcba9876543210fedcba98-0a0b0c"], State: "exited", StartedAt: 0 },
  { Id: "d4", Names: ["loki-postgres"], State: "running" },
]);

check("podman ps: lanes only, states read, the tab from its label", () => {
  const lanes = parsePodmanPs(PS)!;
  assert.equal(lanes.length, 3);
  assert.deepEqual(
    lanes.map((l) => l.state),
    ["running", "stopping", "exited"],
  );
  assert.equal(lanes[0]!.tab, "orangecat~1a2b3c4d");
  assert.equal(lanes[0]!.startedAt, 1796580000 * 1000);
  assert.equal(lanes[1]!.tab, null);
});

check("unreadable podman output is a failed census, not zero lanes", () => {
  assert.equal(parsePodmanPs("Error: no systemd user session"), null);
  assert.equal(parsePodmanPs("{}"), null);
  const v = admitLane({
    lanes: null,
    stoppingSince: new Map(),
    session: unknownSessions,
    memory: roomy,
    now: NOW,
    limits,
  });
  assert.equal(v.admit, false);
  assert.equal(!v.admit && v.reason, "census-failed");
});

check("/proc/meminfo: available bytes and the share of swap in use", () => {
  const m = parseMeminfo(
    "MemTotal:       16000000 kB\nMemFree:  100000 kB\nMemAvailable:    4194304 kB\nSwapTotal:       8388608 kB\nSwapFree:        2097152 kB\n",
  )!;
  assert.equal(m.availableBytes, 4 * GiB);
  assert.equal(m.swapUsed, 0.75);
  assert.equal(
    parseMeminfo("MemAvailable: 1024 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n")!.swapUsed,
    0,
  );
  assert.equal(parseMeminfo("nothing here"), null);
});

check("two working lanes hold a third, but one working and one quiet allow a start", () => {
  const lanes = [
    { ...lane("fc-ws-a", "running"), tab: "active" },
    { ...lane("fc-ws-b", "running"), tab: "quiet" },
  ];
  const input = { lanes, stoppingSince: new Map(), memory: roomy, now: NOW, limits };
  const full = admitLane({ ...input, session: busySessions });
  assert.equal(!full.admit && full.reason, "working-full");
  const session = {
    lastOutputAt: (tab: string) => (tab === "quiet" ? NOW - 180_000 : NOW),
    kept: () => false,
  };
  assert.equal(admitLane({ ...input, session }).admit, true);
});

check("three recently active lanes fill the box until one is long idle", () => {
  const lanes = ["a", "b", "c"].map((tab) => ({ ...lane(`fc-ws-${tab}`, "running"), tab }));
  const input = { lanes, stoppingSince: new Map(), memory: roomy, now: NOW, limits };
  const session = { lastOutputAt: () => NOW - 180_000, kept: () => false };
  const full = admitLane({ ...input, session });
  assert.equal(!full.admit && full.reason, "live-full");
  const withIdleLane = {
    ...session,
    lastOutputAt: (tab: string) => NOW - (tab === "c" ? LANE_LIVE_QUIET_MS : 180_000),
  };
  assert.equal(admitLane({ ...input, session: withIdleLane }).admit, true);
});

check("the home terminal and long-idle lanes leave room, with memory still guarded", () => {
  const lanes = [HOME_TAB, "a", "b"].map((tab) => ({ ...lane(`fc-ws-${tab}`, "running"), tab }));
  const session = {
    lastOutputAt: (tab: string) => (tab === HOME_TAB ? NOW : NOW - LANE_LIVE_QUIET_MS),
    kept: () => false,
  };
  const input = {
    lanes,
    stoppingSince: new Map(),
    session,
    memory: roomy,
    now: NOW,
    limits: { workingMax: 1, liveMax: 1 },
  };
  assert.equal(admitLane(input).admit, true);
  const low = admitLane({ ...input, memory: { availableBytes: 2 * GiB, swapUsed: 0 } });
  assert.equal(!low.admit && low.reason, "low-memory");
});

check("stopping, exited and created containers do not count against the caps", () => {
  const lanes = [
    lane("fc-ws-a", "running"),
    lane("fc-ws-b", "stopping"),
    lane("fc-ws-c", "exited"),
    lane("fc-ws-d", "created"),
    lane("fc-ws-e", "exited"),
  ];
  const since = trackStopping(new Map(), lanes, NOW);
  assert.equal(
    admitLane({
      lanes,
      stoppingSince: since,
      session: unknownSessions,
      memory: roomy,
      now: NOW,
      limits,
    }).admit,
    true,
  );
});

check("a container stopping for over a minute holds new starts until it is reaped", () => {
  const lanes = [lane("fc-ws-a", "stopping")];
  let since = trackStopping(new Map(), lanes, NOW - 90_000);
  since = trackStopping(since, lanes, NOW); // the first sighting is kept
  assert.equal(since.get("fc-ws-a"), NOW - 90_000);
  const v = admitLane({
    lanes,
    stoppingSince: since,
    session: unknownSessions,
    memory: roomy,
    now: NOW,
    limits,
  });
  assert.equal(!v.admit && v.reason, "stuck");
  // Once it is gone, the record goes too.
  assert.equal(trackStopping(since, [lane("fc-ws-a", "exited")], NOW).size, 0);
});

check(
  "under 3 GiB free or real memory pressure: nothing new starts; swap used does not hold",
  () => {
    const low = admitLane({
      lanes: [],
      stoppingSince: new Map(),
      session: unknownSessions,
      memory: { availableBytes: LANE_MIN_AVAILABLE_BYTES - 1, swapUsed: 0 },
      now: NOW,
      limits,
    });
    assert.equal(!low.admit && low.reason, "low-memory");
    const swapWithRam = admitLane({
      lanes: [],
      stoppingSince: new Map(),
      session: unknownSessions,
      memory: { availableBytes: 6.3 * GiB, swapUsed: 0.69, psiSomeAvg10: 0.07 },
      now: NOW,
      limits,
    });
    assert.equal(swapWithRam.admit, true, "cold swap with free RAM is not pressure");
    const pressure = admitLane({
      lanes: [],
      stoppingSince: new Map(),
      session: unknownSessions,
      memory: { availableBytes: 4 * GiB, swapUsed: 0.2, psiSomeAvg10: 12 },
      now: NOW,
      limits,
    });
    assert.equal(!pressure.admit && pressure.reason, "low-memory");
    assert.match(
      !pressure.admit ? pressure.detail : "",
      /4\.0 GiB free, and running work is waiting/,
    );
    assert.equal(parseMemoryPressure("some avg10=0.07 avg60=0.05 avg300=0.01 total=1\n"), 0.07);
  },
);

check("limits: 2 working and 3 live by default; live never below working", () => {
  assert.deepEqual(laneLimits({}), { workingMax: 2, liveMax: 3 });
  assert.deepEqual(laneLimits({ LOKI_LANES_WORKING_MAX: "4" }), { workingMax: 4, liveMax: 4 });
  assert.deepEqual(laneLimits({ LOKI_LANES_WORKING_MAX: "x", LOKI_LANES_LIVE_MAX: "0" }), {
    workingMax: 2,
    liveMax: 3,
  });
});

check("a quiet lane at a heavy step keeps its place; an idle one beside it does not", () => {
  const lanes = ["quiet", "locked", "printing"].map((tab) => ({
    ...lane(`fc-ws-${tab}`, "running"),
    tab,
  }));
  const verdict = admitLane({
    lanes,
    stoppingSince: new Map(),
    session: {
      lastOutputAt: (tab) => (tab === "printing" ? NOW : NOW - LANE_LIVE_QUIET_MS),
      kept: (tab) => tab === "locked",
    },
    memory: roomy,
    now: NOW,
    limits,
  });
  assert.deepEqual(verdict, {
    admit: false,
    reason: "working-full",
    detail: "2 of 2 in use",
    holding: ["locked", "printing"],
  });
});

check("a session kept open but silent for an hour frees its place for the queue", () => {
  const lanes = ["shop", "blog"].map((tab) => ({ ...lane(`fc-ws-${tab}`, "running"), tab }));
  const at = (quietMs: number) =>
    admitLane({
      lanes,
      stoppingSince: new Map(),
      session: { lastOutputAt: () => NOW - quietMs, kept: () => true },
      memory: roomy,
      now: NOW,
      limits,
    });
  assert.equal(at(QUIET_COMMAND_MAX_MS - 1).admit, false, "a long quiet command is work");
  // The queued job asks again at its next check and gets in.
  assert.equal(at(QUIET_COMMAND_MAX_MS).admit, true, "both places held by nobody at work");
});

check("containers nobody holds a session for never fill the working places", () => {
  const old = [lane("fc-ws-a", "running"), { ...lane("fc-ws-b", "running"), tab: "forgotten" }];
  const count = (lanes: Parameters<typeof laneOccupancy>[0]) => {
    const { running, working } = laneOccupancy(lanes, unknownSessions, NOW);
    return { running, working };
  };
  assert.deepEqual(count(old), { running: 0, working: 0 });
  // One that has just started is starting, and one with no date is only open.
  const young = { ...lane("fc-ws-c", "running"), startedAt: NOW - 30_000 };
  const undated = { ...lane("fc-ws-d", "running"), startedAt: null };
  assert.deepEqual(count([young, undated]), {
    running: 2,
    working: 1,
  });
  // One that does not answer is the watchdog's, and holds its place until then.
  assert.deepEqual(count([lane("fc-ws-e", "unanswering")]), {
    running: 1,
    working: 1,
  });
});

check("nothing starts on a disk that is nearly full, and it says so", () => {
  const at = (freeGb: number, totalGb = 200) =>
    admitLane({
      lanes: [],
      stoppingSince: new Map(),
      session: busySessions,
      memory: roomy,
      disk: { freeBytes: freeGb * GiB, totalBytes: totalGb * GiB },
      now: NOW,
      limits,
    });
  assert.equal(at(22).admit, true, "85% used is a warning, not a stop");
  const full = at(4);
  assert.equal(!full.admit && full.reason, "low-disk");
  assert.equal(
    builderSlotWaitLine(!full.admit ? full : null),
    "Waiting for the builder to have room on its disk (4.0 GB free).",
  );
  assert.equal(at(9).admit, false, "95% used, whatever that is in gigabytes");
  assert.equal(at(60, 0).admit, true, "a total of nothing is no reading");
});

check("the structured hold preserves the reason and presents plain words", () => {
  const v = admitLane({
    lanes: ["a", "b"].map((tab) => ({ ...lane(`fc-ws-${tab}`, "running"), tab })),
    stoppingSince: new Map(),
    session: busySessions,
    memory: roomy,
    now: NOW,
    limits,
  });
  assert.equal(v.admit, false);
  const text = laneRefusal(v as Extract<typeof v, { admit: false }>);
  assert.equal(text, "Waiting for a free place: 2 of 2 in use, by A and B.");
  // It says whose sessions have the places, and only the reader's own.
  const taken = {
    reason: "working-full" as const,
    detail: "2 of 2 in use",
    holding: ["shop~a1b2c3d4", "blog"],
  };
  assert.equal(
    builderSlotWaitLine(taken),
    "Waiting for a free place: 2 of 2 in use, by Shop and Blog.",
  );
  assert.deepEqual(withOwnPlaces(taken, ["Blog"]).holding, ["blog"]);
  assert.equal("holding" in withOwnPlaces(taken, []), false);
  assert.equal(parseLaneHold({ ...taken, holding: [7, ""] })?.holding, undefined);
  const full = { reason: "live-full", detail: "3 of 3 running" };
  assert.equal(builderSlotWaitLine(full), "Waiting for a free place: 3 of 3 in use.");
  const stuck = { reason: "stuck", detail: "container still stopping" };
  assert.equal(builderSlotWaitLine(stuck), "Waiting for another session to finish closing.");
  assert.match(builderSlotWaitLine({ reason: "swap-full", detail: "swap 75% used" }), /75%/);
  assert.equal(parseLaneHold({ reason: "other", detail: "x" }), null);
  // A hold for memory carries who holds the most of it, and nothing malformed.
  const holder = largestHolder([
    { tab: "shop", memoryBytes: 2 * GiB },
    { tab: "loki", memoryBytes: 5 * GiB },
    { tab: null, memoryBytes: 9 * GiB },
    { tab: "quiet", memoryBytes: null },
  ]);
  assert.deepEqual(holder, { tab: "loki", bytes: 5 * GiB });
  assert.equal(largestHolder([]), undefined);
  const hold = { reason: "low-memory", detail: "0.8 GiB available", holder };
  assert.deepEqual(parseLaneHold(hold), hold);
  assert.equal(parseLaneHold({ ...hold, holder: { tab: 7, bytes: 1 } })?.holder, undefined);
});

check(
  "reconcile: stuck, exited and orphaned containers are closed; a session with no container is forgotten",
  () => {
    const lanes: LaneContainer[] = [
      { ...lane("fc-ws-live", "running"), tab: "orangecat" },
      { ...lane("fc-ws-orphan", "running"), tab: "causius" },
      { ...lane("fc-ws-young", "running"), tab: "heidi", startedAt: NOW - 60_000 },
      { ...lane("fc-ws-stuck", "stopping"), tab: "biaslens" },
      { ...lane("fc-ws-stopping", "stopping"), tab: "solon" },
      { ...lane("fc-ws-dead", "exited"), tab: "evig" },
    ];
    const since = new Map([
      ["fc-ws-stuck", NOW - 120_000],
      ["fc-ws-stopping", NOW - 10_000],
    ]);
    const actions = reconcileLanes({
      lanes,
      sessionTabs: ["orangecat", "diplodoctor"],
      stoppingSince: since,
      now: NOW,
    });
    assert.deepEqual(actions, [
      { kind: "close", name: "fc-ws-orphan", why: "orphan" },
      { kind: "close", name: "fc-ws-stuck", why: "stuck-stopping" },
      { kind: "close", name: "fc-ws-dead", why: "exited" },
      { kind: "forget-tab", tab: "diplodoctor", why: "no-container" },
    ]);
  },
);

check("reconcile: a healthy box has nothing to do", () => {
  const lanes = [{ ...lane("fc-ws-a", "running"), tab: "orangecat" }];
  assert.deepEqual(
    reconcileLanes({ lanes, sessionTabs: ["orangecat"], stoppingSince: new Map(), now: NOW }),
    [],
  );
});

console.log(`lane-admission: ${n} passed`);
