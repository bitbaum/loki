/**
 * The frozen-box watchdog (lib/agent-execution/box-watch): the rules, with
 * 10 Dec 2026 as the first fixture. Pure: the process table, the lookups and
 * the cgroup are values.
 */
import assert from "node:assert/strict";
import {
  BOX_GROUP_PINNED_MS,
  BOX_MEMORY_MAX_DEFAULT_BYTES,
  BOX_MEMORY_WARN_SHARE,
  BOX_OVER_CAP_MS,
  BOX_UNANSWERED_MS,
  BOX_WATCH_START,
  boxMemoryCapBytes,
  boxWatchMode,
  boxesFromProcesses,
  groupPinned,
  laneFromLookup,
  laneNamesFromStore,
  machineUnderPressure,
  parseMemorySize,
  recentStops,
  resumeAfterStopPrompt,
  sanitizeStoppedLanes,
  stoppedLaneSentence,
  stoppedLaneShort,
  watchBoxes,
  type BoxReading,
  type BoxWatchMemory,
  type GroupReading,
  type MachineMemory,
  type ProcRow,
} from "../../src/lib/agent-execution/box-watch";
import {
  INCIDENT_21_DEC_AVAILABLE_BYTES,
  INCIDENT_21_DEC_CAP_BYTES,
  INCIDENT_21_DEC_PROCESS_COUNT,
  INCIDENT_21_DEC_RSS_SUM_BYTES,
  INCIDENT_21_DEC_TOTAL_BYTES,
  chooseBoxMemory,
  cgroupIsTheBox,
  cgroupWorkingSetBytes,
  pidsForProcessMemory,
} from "../../src/lib/agent-execution/box-memory";
import {
  admitLane,
  reconcileLanes,
  type LaneContainer,
} from "../../src/lib/agent-execution/lane-admission";
import { buildSessionIndex } from "../../src/lib/session-index";
import { sanitizeMachineInfo } from "../../src/lib/machine-info";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

const GiB = 1024 ** 3;
const NOW = Date.parse("2026-12-10T16:56:00Z"); // 17:56 in Zurich
const CAP = BOX_MEMORY_MAX_DEFAULT_BYTES;
const PRESSURE: MachineMemory = {
  memAvailableBytes: 1.5 * GiB,
  memTotalBytes: 15.6 * GiB,
  psiSomeAvg10: 0,
};
const ROOMY: MachineMemory = {
  memAvailableBytes: INCIDENT_21_DEC_AVAILABLE_BYTES,
  memTotalBytes: INCIDENT_21_DEC_TOTAL_BYTES,
  psiSomeAvg10: 0.2,
};
const FROZEN = "fc-ws-3e3e35b2aaaaaaaaaaaaaaaa-0a1b2c";
const OTHER = "fc-ws-7bdb7dd1bbbbbbbbbbbbbbbb-d4e5f6";
const ID = "9f8e7d6c5b4a39281706f5e4d3c2b1a0998877665544332211ffeeddccbbaa00";

const box = (over: Partial<BoxReading> & { name: string }): BoxReading => ({
  tab: null,
  alive: true,
  answered: true,
  memoryBytes: 1 * GiB,
  lastOutputAt: NOW,
  ...over,
});

/** Run the watch over readings taken every 15 s for `ms`, as the runner does. */
function watchFor(
  ms: number,
  at: (now: number) => {
    boxes: BoxReading[];
    group: GroupReading | null;
    machine?: MachineMemory | null;
    capBytes?: number;
  },
) {
  let memory: BoxWatchMemory = BOX_WATCH_START;
  const stops: { at: number; name: string; why: string }[] = [];
  const warnings: { at: number; name: string; why: string }[] = [];
  for (let t = 0; t <= ms; t += 15_000) {
    const snap = at(NOW + t);
    const r = watchBoxes({
      boxes: snap.boxes,
      group: snap.group,
      machine: snap.machine ?? PRESSURE,
      memory,
      capBytes: snap.capBytes ?? CAP,
      now: NOW + t,
    });
    memory = r.memory;
    for (const s of r.stops) stops.push({ at: t, name: s.name, why: s.why });
    for (const w of r.warnings) warnings.push({ at: t, name: w.name, why: w.why });
  }
  return { stops, warnings };
}

// ── Which boxes are alive ─────────────────────────────────────────────────

const PROCS: ProcRow[] = [
  { pid: 1, ppid: 0, args: ["/sbin/init"] },
  { pid: 900, ppid: 1, args: ["node", "scripts/box-runner.ts"] },
  {
    pid: 4000,
    ppid: 1,
    started: 500,
    args: [
      "/usr/bin/conmon",
      "--api-version",
      "1",
      "-c",
      ID,
      "-u",
      ID,
      "-r",
      "/usr/bin/runsc",
      "-n",
      FROZEN,
    ],
  },
  { pid: 4010, ppid: 4000, args: ["runsc-gofer", "--root=/run/runsc", "gofer", ID] },
  { pid: 4011, ppid: 4000, args: ["runsc-sandbox", "--root=/run/runsc", "boot", ID] },
  { pid: 4012, ppid: 4011, args: ["exe"] }, // a stub process of the sandbox
  { pid: 5000, ppid: 1, args: ["/usr/bin/conmon", "-c", "aaaa", "-n", "loki-postgres"] },
  { pid: 5001, ppid: 900, args: ["podman", "run", "--name", FROZEN, "loki-agent:latest"] },
];

check("the process table names each lane box and every process in it", () => {
  const boxes = boxesFromProcesses(PROCS);
  assert.equal(boxes.length, 1, "another container's monitor is not a lane");
  assert.equal(boxes[0]!.name, FROZEN);
  assert.equal(boxes[0]!.id, ID);
  assert.deepEqual(boxes[0]!.pids, [4000, 4010, 4011, 4012]);
  assert.equal(boxes[0]!.started, 500);
  // The runner, and the podman client it holds the terminal with, are not the box.
  assert.ok(!boxes[0]!.pids.includes(900) && !boxes[0]!.pids.includes(5001));
});

check("podman's store file lists lane containers that have no process", () => {
  const store = JSON.stringify([
    { id: "a", names: [FROZEN] },
    { id: "b", names: ["loki-postgres"] },
    { id: "c", names: [OTHER] },
  ]);
  assert.deepEqual(laneNamesFromStore(store), [FROZEN, OTHER]);
  assert.equal(laneNamesFromStore("not json"), null);
  assert.equal(laneNamesFromStore("{}"), null);
});

// ── One lookup per container ──────────────────────────────────────────────

check("a lookup that answers gives the state, the start time and the tab", () => {
  const lane = laneFromLookup({
    name: OTHER,
    lookup: {
      kind: "answered",
      stdout: `running|"2026-12-10T15:00:00.5+01:00"|runner:loki~7bdb7dd1|${ID}\n`,
    },
    alive: true,
    sessionTab: null,
  })!;
  assert.equal(lane.state, "running");
  assert.equal(lane.tab, "loki~7bdb7dd1");
  assert.equal(lane.startedAt, Date.parse("2026-12-10T15:00:00.5+01:00"));
  assert.equal(lane.id, ID);
});

check("no answer from a live box is `unanswering`, never a failed census", () => {
  const lane = laneFromLookup({
    name: FROZEN,
    lookup: { kind: "silent" },
    alive: true,
    sessionTab: "loki~3e3e35b2",
  })!;
  assert.equal(lane.state, "unanswering");
  assert.equal(lane.tab, "loki~3e3e35b2");
});

check("a container podman does not know: running while it has processes, else gone", () => {
  const running = laneFromLookup({
    name: FROZEN,
    lookup: { kind: "unknown" },
    alive: true,
    sessionTab: null,
  });
  assert.equal(running?.state, "running");
  assert.equal(
    laneFromLookup({ name: FROZEN, lookup: { kind: "unknown" }, alive: false, sessionTab: null }),
    null,
  );
});

check("an exited container still reads as exited, for the reaper", () => {
  const lane = laneFromLookup({
    name: OTHER,
    lookup: { kind: "answered", stdout: `exited|"0001-01-01T00:00:00Z"|<no value>|${ID}` },
    alive: false,
    sessionTab: null,
  })!;
  assert.equal(lane.state, "exited");
  assert.equal(lane.startedAt, null);
  assert.equal(lane.tab, null);
});

check("one frozen box no longer stops the others being counted or started", () => {
  const lanes: LaneContainer[] = [
    { name: FROZEN, id: "", state: "unanswering", startedAt: null, tab: "loki~3e3e35b2" },
    { name: OTHER, id: ID, state: "running", startedAt: NOW - 3_600_000, tab: "loki~7bdb7dd1" },
  ];
  const input = {
    lanes,
    stoppingSince: new Map<string, number>(),
    session: { lastOutputAt: () => NOW - 180_000, kept: () => false },
    memory: { availableBytes: 8 * GiB, swapUsed: 0.1 },
    now: NOW,
  };
  // It holds a place: with two live of three, a third may start.
  assert.equal(admitLane({ ...input, limits: { workingMax: 2, liveMax: 3 } }).admit, true);
  const full = admitLane({ ...input, limits: { workingMax: 2, liveMax: 2 } });
  assert.equal(!full.admit && full.reason, "live-full");
  // Nobody can say what it is doing, so it counts as working.
  const frozen = admitLane({ ...input, limits: { workingMax: 1, liveMax: 3 } });
  assert.equal(!frozen.admit && frozen.reason, "working-full");
  // The reaper does not forget its session: the watchdog decides.
  assert.deepEqual(
    reconcileLanes({
      lanes,
      sessionTabs: ["loki~3e3e35b2", "loki~7bdb7dd1"],
      stoppingSince: new Map(),
      now: NOW,
    }),
    [],
  );
});

// ── The decision ──────────────────────────────────────────────────────────

check("10 Dec: no answer and no output for three minutes, the box is stopped", () => {
  const { stops } = watchFor(10 * 60_000, () => ({
    boxes: [
      box({
        name: FROZEN,
        tab: "loki~3e3e35b2",
        answered: false,
        memoryBytes: null,
        lastOutputAt: NOW,
      }),
      box({ name: OTHER, tab: "loki~7bdb7dd1" }),
    ],
    group: null,
  }));
  assert.equal(stops[0]!.name, FROZEN);
  assert.equal(stops[0]!.why, "not-answering");
  assert.equal(stops[0]!.at, BOX_UNANSWERED_MS, "after three minutes, not the hour it took");
  assert.ok(
    stops.every((s) => s.name === FROZEN),
    "its neighbour is left alone",
  );
});

check("slow to answer but printing is not frozen", () => {
  const { stops } = watchFor(10 * 60_000, (now) => ({
    boxes: [box({ name: OTHER, answered: false, lastOutputAt: now - 20_000 })],
    group: null,
  }));
  assert.deepEqual(stops, []);
});

check("one missed lookup, then an answer: the count starts again", () => {
  const { stops } = watchFor(10 * 60_000, (now) => ({
    boxes: [
      box({
        name: OTHER,
        answered: Math.floor((now - NOW) / 15_000) % 8 !== 0,
        lastOutputAt: NOW - 3_600_000,
      }),
    ],
    group: null,
  }));
  assert.deepEqual(stops, []);
});

check(
  "a box over its own cap for half a minute is stopped when the machine is under pressure; a spike is not",
  () => {
    const over = watchFor(2 * 60_000, () => ({
      boxes: [box({ name: FROZEN, memoryBytes: 7.5 * GiB }), box({ name: OTHER })],
      group: null,
      machine: PRESSURE,
    }));
    assert.equal(over.stops[0]!.why, "over-memory");
    assert.equal(over.stops[0]!.at, BOX_OVER_CAP_MS);
    assert.ok(over.stops.every((s) => s.name === FROZEN));

    const spike = watchFor(2 * 60_000, (now) => ({
      boxes: [box({ name: FROZEN, memoryBytes: now === NOW + 15_000 ? 6 * GiB : 3 * GiB })],
      group: null,
      machine: PRESSURE,
    }));
    assert.deepEqual(spike.stops, []);
  },
);

check("21 Dec: 13.9 GB summed across 167 processes, 6.4 GB still free: warn, do not kill", () => {
  assert.equal(INCIDENT_21_DEC_PROCESS_COUNT, 167);
  assert.ok(INCIDENT_21_DEC_RSS_SUM_BYTES > INCIDENT_21_DEC_CAP_BYTES);
  assert.equal(machineUnderPressure(ROOMY), false);
  const pass = watchFor(2 * 60_000, () => ({
    boxes: [
      box({
        name: FROZEN,
        tab: "loki~cursor",
        memoryBytes: INCIDENT_21_DEC_RSS_SUM_BYTES,
        memorySource: "rss",
      }),
    ],
    group: null,
    machine: ROOMY,
    capBytes: INCIDENT_21_DEC_CAP_BYTES,
  }));
  assert.deepEqual(pass.stops, [], "the machine still had 6.4 GB available");
  assert.equal(pass.warnings[0]?.why, "over-cap-free");
  assert.equal(pass.warnings.length, 1, "warned once, not every 15 s");
});

check("85% of the cap warns and leaves the session running", () => {
  const held = Math.ceil(CAP * BOX_MEMORY_WARN_SHARE);
  const pass = watchFor(60_000, () => ({
    boxes: [box({ name: OTHER, memoryBytes: held, memorySource: "pss" })],
    group: null,
    machine: ROOMY,
  }));
  assert.deepEqual(pass.stops, []);
  assert.equal(pass.warnings[0]?.why, "near-cap");
});

check(
  "the cap is the configured floor, or half of free memory, never above total minus the reserve",
  () => {
    assert.equal(boxMemoryCapBytes({}, null), 4.5 * GiB);
    // 21 Dec: configured 7 GB, half of 6.4 GB available is 3.2 GB, so the floor holds.
    assert.equal(
      boxMemoryCapBytes(
        { LOKI_BOX_MEMORY_MAX: "7g" },
        {
          memAvailableBytes: INCIDENT_21_DEC_AVAILABLE_BYTES,
          memTotalBytes: INCIDENT_21_DEC_TOTAL_BYTES,
        },
      ),
      INCIDENT_21_DEC_CAP_BYTES,
    );
    // Idle machine: half of 12 GB available raises a 4.5 GB floor to 6 GB.
    assert.equal(
      boxMemoryCapBytes({}, { memAvailableBytes: 12 * GiB, memTotalBytes: 15.6 * GiB }),
      6 * GiB,
    );
    // Never above total minus 3 GB, even if the setting asks for more.
    assert.equal(
      boxMemoryCapBytes(
        { LOKI_BOX_MEMORY_MAX: "20g" },
        { memAvailableBytes: 14 * GiB, memTotalBytes: 15.6 * GiB },
      ),
      15.6 * GiB - 3 * GiB,
    );
  },
);

check("cgroup working set drops inactive file cache; a shared runner cgroup is not the box", () => {
  assert.equal(cgroupWorkingSetBytes(8 * GiB, 2 * GiB), 6 * GiB);
  assert.equal(
    chooseBoxMemory({
      cgroupBytes: 5.1 * GiB,
      pssBytes: 13.9 * GiB,
      rssBytes: 13.9 * GiB,
      memoryFileBytes: 0,
    })?.source,
    "cgroup",
  );
  assert.equal(
    chooseBoxMemory({
      cgroupBytes: null,
      pssBytes: 4.8 * GiB,
      rssBytes: 13.9 * GiB,
      memoryFileBytes: 0,
    })?.bytes,
    4.8 * GiB,
  );
  assert.equal(cgroupIsTheBox("/sys/fs/cgroup/user.slice", "/sys/fs/cgroup/user.slice"), false);
  const gvisor = pidsForProcessMemory([1, 2, 3], (pid) =>
    pid === 1 ? ["conmon"] : pid === 2 ? ["runsc-sandbox"] : ["exe"],
  );
  assert.deepEqual(gvisor, [1, 2], "gVisor stubs are not summed");
});

check("a typecheck with the 3 GB heap the lane rules ask for fits under the cap", () => {
  assert.equal(BOX_MEMORY_MAX_DEFAULT_BYTES, 4.5 * GiB);
  const { stops } = watchFor(5 * 60_000, () => ({
    boxes: [box({ name: OTHER, memoryBytes: 4.1 * GiB })],
    group: null,
  }));
  assert.deepEqual(stops, []);
});

check("the builder pinned at its limit and stalled: the largest box goes, once a minute", () => {
  // The unit's numbers on 10 Dec: MemoryHigh 5 GiB, everything waiting.
  const pinned: GroupReading = { limitBytes: 5 * GiB, heldBytes: 4.9 * GiB, stalledPercent: 85 };
  assert.equal(groupPinned(pinned), true);
  const { stops } = watchFor(90_000, () => ({
    boxes: [
      box({ name: FROZEN, memoryBytes: 3.9 * GiB }),
      box({ name: OTHER, memoryBytes: 0.6 * GiB }),
    ],
    group: pinned,
  }));
  assert.deepEqual(stops, [{ at: BOX_GROUP_PINNED_MS, name: FROZEN, why: "builder-at-limit" }]);
});

check("a full page cache is not a pinned builder", () => {
  // At the limit by the kernel's count, but most of it can be handed back.
  assert.equal(groupPinned({ limitBytes: 5 * GiB, heldBytes: 2 * GiB, stalledPercent: 0 }), false);
  // Held, but nothing waits: work is getting done.
  assert.equal(
    groupPinned({ limitBytes: 5 * GiB, heldBytes: 4.8 * GiB, stalledPercent: 2 }),
    false,
  );
  // No stall reading: only when almost all of the limit is held.
  assert.equal(
    groupPinned({ limitBytes: 5 * GiB, heldBytes: 4.6 * GiB, stalledPercent: null }),
    false,
  );
  assert.equal(
    groupPinned({ limitBytes: 5 * GiB, heldBytes: 4.9 * GiB, stalledPercent: null }),
    true,
  );
  // Unknown is not pinned.
  assert.equal(groupPinned(null), false);
  assert.equal(groupPinned({ limitBytes: null, heldBytes: null, stalledPercent: 99 }), false);
});

check("nothing measured, nothing stopped", () => {
  const { stops } = watchFor(10 * 60_000, () => ({
    boxes: [box({ name: OTHER, memoryBytes: null })],
    group: { limitBytes: 5 * GiB, heldBytes: 4.95 * GiB, stalledPercent: 90 },
  }));
  assert.deepEqual(stops, [], "with no box measured there is no largest box to name");
});

// ── Settings ──────────────────────────────────────────────────────────────

check("the watchdog acts unless told to log or stop; the cap reads sizes", () => {
  assert.equal(boxWatchMode({}), "act");
  assert.equal(boxWatchMode({ LOKI_BOX_WATCHDOG: "log" }), "log");
  assert.equal(boxWatchMode({ LOKI_BOX_WATCHDOG: " OFF " }), "off");
  assert.equal(boxWatchMode({ LOKI_BOX_WATCHDOG: "yes" }), "act");
  assert.equal(parseMemorySize("4g"), 4 * GiB);
  assert.equal(parseMemorySize("4.5G"), 4.5 * GiB);
  assert.equal(parseMemorySize("4608m"), 4608 * 1024 ** 2);
  assert.equal(parseMemorySize("6GiB"), 6 * GiB);
  assert.equal(parseMemorySize("lots"), null);
  assert.equal(parseMemorySize("0"), null);
  assert.equal(boxMemoryCapBytes({}), 4.5 * GiB);
  assert.equal(boxMemoryCapBytes({ LOKI_BOX_MEMORY_MAX: "6g" }), 6 * GiB);
  assert.equal(boxMemoryCapBytes({ LOKI_BOX_MEMORY_MAX: "nonsense" }), 4.5 * GiB);
});

// ── What a person is told ─────────────────────────────────────────────────

const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

check("a stop is told for a day, newest first, once per tab", () => {
  const stops = recentStops(
    [
      { tab: "loki~3e3e35b2", why: "over-memory", at: at(200) },
      { tab: "Loki~3E3E35B2", why: "not-answering", at: at(5) },
      { tab: "heidi", why: "builder-at-limit", at: at(25 * 60) },
    ],
    NOW,
  );
  assert.deepEqual(stops, [{ tab: "Loki~3E3E35B2", why: "not-answering", at: at(5) }]);
});

check("the heartbeat's list is kept only where it is well-formed", () => {
  const runnerLimits = {
    workingMax: 2,
    liveMax: 3,
    minAvailableMb: 3072,
    maxSwapPercent: 60,
    boxMemoryMb: 4608,
    agentDetectSeconds: 300,
    providerProbeSeconds: 21600,
    injectPickupSeconds: 5,
  };
  const machine = sanitizeMachineInfo({
    hostname: "bitbaum",
    cpus: 8,
    memTotalMb: 16000,
    memAvailableMb: 6000,
    runnerLimits,
    stopped: [
      { tab: "loki~3e3e35b2", why: "not-answering", at: at(5) },
      { tab: "x", why: "because", at: at(5) },
      { tab: "y", why: "over-memory", at: "yesterday" },
      "nonsense",
    ],
  })!;
  assert.deepEqual(machine.stopped, [{ tab: "loki~3e3e35b2", why: "not-answering", at: at(5) }]);
  assert.deepEqual(machine.runnerLimits, runnerLimits);
  assert.equal(
    sanitizeMachineInfo({
      hostname: "g",
      cpus: 4,
      memTotalMb: 1000,
      memAvailableMb: 500,
      runnerLimits: { ...runnerLimits, maxSwapPercent: 101 },
    })?.runnerLimits,
    undefined,
  );
  assert.deepEqual(sanitizeStoppedLanes("nope"), []);
  // A runner that does not watch its boxes sends none, and none is stored.
  assert.equal(
    "stopped" in
      sanitizeMachineInfo({ hostname: "g", cpus: 4, memTotalMb: 1000, memAvailableMb: 500 })!,
    false,
  );
});

check("the session shows as ended, resumable, with why Loki stopped it", () => {
  const run = {
    id: "run-1",
    projectKey: "loki",
    adapter: "claude",
    startedAt: new Date(NOW - 3 * 3_600_000),
    finishedAt: null,
    outcome: null,
    sessionTab: "loki~3e3e35b2",
    channel: "cloud",
    model: null,
    title: "Loki redesign",
    error: null,
    delivered: true,
    folder: "/home/ubuntu/.loki/worktrees/loki-3e3e35b2",
    lastProgressAt: new Date(NOW - 60_000),
  };
  const index = (stopped: { tab: string; why: "not-answering"; at: string }[]) =>
    buildSessionIndex({
      snapshots: [
        {
          channel: "cloud",
          observedAt: new Date(NOW),
          // The watchdog ended the session, so the tab is no longer open.
          openTabs: ["loki~7bdb7dd1"],
          panes: [],
          stopped,
        },
      ],
      runs: [run],
      now: NOW,
    }).find((r) => r.tab === "loki~3e3e35b2")!;

  const row = index([{ tab: "loki~3e3e35b2", why: "not-answering", at: at(1) }]);
  assert.equal(row.liveness, "ended_resumable");
  assert.deepEqual(row.stopped, { why: "not-answering", at: at(1) });
  // A stop from before this run began belongs to an earlier session.
  assert.equal(index([{ tab: "loki~3e3e35b2", why: "not-answering", at: at(600) }]).stopped, null);
  assert.equal(index([]).stopped, null);
});

check("the words say what Loki did and that nothing is lost; no inside names", () => {
  for (const why of ["not-answering", "over-memory", "builder-at-limit"] as const) {
    for (const text of [stoppedLaneSentence(why), stoppedLaneShort(why)]) {
      assert.match(text, /Loki/);
      assert.doesNotMatch(text, /cgroup|container|box|gVisor|podman|lane|engine/i);
    }
    assert.match(stoppedLaneSentence(why), /kept/);
    assert.match(stoppedLaneSentence(why), /Resume/);
    assert.match(
      resumeAfterStopPrompt(why, "/home/ubuntu/.loki/worktrees/loki-3e3e35b2"),
      /worktree/,
    );
  }
});

console.log(`\nbox-watch: ${n} checks passed`);
