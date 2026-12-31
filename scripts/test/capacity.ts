/**
 * Capacity snapshot v1, producer side (lib/capacity): admit per reason code,
 * the runner's limits file, the snapshot and the heartbeat cadence. Pure but
 * for a throwaway limits file.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeAdmit } from "../../src/lib/capacity/admit";
import { createAdmitTracker, createHeartbeatSchedule } from "../../src/lib/capacity/cadence";
import {
  loadRunnerLimits,
  machineConsent,
  withFileLimits,
} from "../../src/lib/capacity/limits-file";
import { parseCapacity } from "../../src/lib/capacity/schema";
import { buildCapacity, engineStates } from "../../src/lib/capacity/snapshot";
import { admitLane, laneLimits } from "../../src/lib/agent-execution/lane-admission";
import {
  RUNNER_HEARTBEAT_MS,
  RUNNER_OFFLINE_THRESHOLD_MS,
  RUNNER_PUSH_RETRY_MS,
  RUNNER_QUEUED_PUSH_MS,
} from "../../src/lib/constants/runner";
import type { ProviderInventoryEntry } from "../../src/lib/agents/provider-inventory";
import type { LaneHold } from "../../src/lib/execution-status";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

const NOW = Date.parse("2026-12-23T12:00:00Z");
const GiB = 1024 ** 3;
const MB = 1024 ** 2;
const yes = { admit: true } as const;
const held = (reason: LaneHold["reason"]) => ({ admit: false as const, reason, detail: "x" });

check("each verdict of admission has its code", () => {
  const code = (r: Parameters<typeof held>[0]) =>
    computeAdmit({ optIn: true, verdict: held(r) }).reason;
  assert.equal(code("working-full"), "lanes_full");
  assert.equal(code("live-full"), "lanes_full");
  assert.equal(code("stuck"), "lanes_full");
  assert.equal(code("low-memory"), "mem_low");
  assert.equal(code("swap-full"), "swap_high");
  assert.equal(code("census-failed"), "offline");
  assert.deepEqual(computeAdmit({ optIn: true, verdict: yes }), { ok: true, reason: null });
});

check("not opted in wins over everything", () => {
  assert.deepEqual(computeAdmit({ optIn: false, verdict: yes }), {
    ok: false,
    reason: "opt_in_off",
  });
  assert.equal(computeAdmit({ optIn: false, verdict: held("low-memory") }).reason, "opt_in_off");
});

check("no tool that can start is engine_missing; tools not looked at are not", () => {
  const engines = { claude: { state: "missing" as const }, codex: { state: "out" as const } };
  assert.equal(computeAdmit({ optIn: true, verdict: yes, engines }).reason, "engine_missing");
  assert.equal(computeAdmit({ optIn: true, verdict: yes, engines: {} }).ok, true);
  assert.equal(computeAdmit({ optIn: true, verdict: yes }).ok, true);
});

check("admit follows admitLane itself", () => {
  const base = {
    stoppingSince: new Map<string, number>(),
    session: { lastOutputAt: () => NOW, kept: () => false },
    now: NOW,
    limits: { workingMax: 1, liveMax: 3 },
  };
  const lane = { name: "a", id: "a", state: "running" as const, startedAt: NOW, tab: "a" };
  const full = admitLane({ ...base, lanes: [lane], memory: null });
  assert.equal(computeAdmit({ optIn: true, verdict: full }).reason, "lanes_full");
  const low = admitLane({ ...base, lanes: [], memory: { availableBytes: GiB, swapUsed: 0 } });
  assert.equal(computeAdmit({ optIn: true, verdict: low }).reason, "mem_low");
});

const dir = mkdtempSync(join(tmpdir(), "loki-limits-"));
const file = (name: string, content: string) => {
  const path = join(dir, name);
  writeFileSync(path, content);
  return { LOKI_RUNNER_LIMITS_FILE: path };
};
const GOOD = JSON.stringify({
  max_lanes: 4,
  max_swap_pct: 70,
  min_mem_avail_mb: 2048,
  lane_mem_limit_mb: 6144,
  opt_in: true,
  kind: "server",
});

check("a limits file is read from the path the environment names", () => {
  const got = loadRunnerLimits(file("good.json", GOOD));
  assert.equal(got.source, "file");
  assert.deepEqual(got.limits, {
    max_lanes: 4,
    max_swap_pct: 70,
    min_mem_avail_mb: 2048,
    lane_mem_limit_mb: 6144,
  });
  assert.equal(got.optIn, true);
  assert.equal(got.kind, "server");
  assert.equal(laneLimits(got.env).workingMax, 4);
});

check("a missing or invalid file gives today's limits, and says default", () => {
  const today = {
    max_lanes: 2,
    max_swap_pct: 60,
    min_mem_avail_mb: 3072,
    lane_mem_limit_mb: 4608,
  };
  for (const env of [
    { LOKI_RUNNER_LIMITS_FILE: join(dir, "none.json") },
    file("broken.json", "{"),
    file("short.json", JSON.stringify({ max_lanes: 4 })),
    file("bad.json", GOOD.replace('"server"', '"toaster"')),
  ]) {
    const got = loadRunnerLimits(env);
    assert.equal(got.source, "default");
    assert.deepEqual(got.limits, today);
    assert.equal(got.optIn, undefined);
    assert.equal(withFileLimits(env), env);
  }
});

check("environment beats the file", () => {
  const got = loadRunnerLimits({
    ...file("env.json", GOOD),
    LOKI_LANES_WORKING_MAX: "3",
    LOKI_LANE_MIN_MEMORY_MB: "1000",
    LOKI_BOX_MEMORY_MAX: "5g",
    LOKI_LANE_MAX_SWAP_PERCENT: "40",
  });
  assert.deepEqual(got.limits, {
    max_lanes: 3,
    max_swap_pct: 40,
    min_mem_avail_mb: 1000,
    lane_mem_limit_mb: 5120,
  });
});

check("a server takes work unless told not to; a person's computer only when told", () => {
  assert.deepEqual(machineConsent({ server: true }), { kind: "server", optIn: true });
  assert.deepEqual(machineConsent({ server: false }), { kind: "laptop", optIn: false });
  assert.equal(machineConsent({ server: false, optIn: true }).optIn, true);
  assert.equal(machineConsent({ server: true, optIn: false }).optIn, false);
});
rmSync(dir, { recursive: true, force: true });

const tool = (id: string, over: Partial<ProviderInventoryEntry> = {}): ProviderInventoryEntry => ({
  id,
  label: id,
  kind: "cli",
  installed: true,
  path: null,
  version: null,
  auth: "login",
  authVia: null,
  probe: null,
  healthy: false,
  nextAction: null,
  ...over,
});
const used = (share: number) => ({
  limits: {
    source: "codex log",
    readAt: new Date(NOW).toISOString(),
    windows: [{ used: share, minutes: 300, resetsAt: new Date(NOW + 3_600_000).toISOString() }],
  },
});

check("engines read ok, limited, out or missing", () => {
  const got = engineStates(
    [
      tool("claude"),
      tool("codex", used(0.95)),
      tool("cursor", used(1)),
      tool("grok", { auth: "none" }),
      tool("gemini", { installed: false }),
      tool("gateway", { kind: "gateway" }),
    ],
    NOW,
  );
  assert.deepEqual(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.state])), {
    claude: "ok",
    codex: "limited",
    cursor: "out",
    grok: "out",
    gemini: "missing",
  });
});

const readings: Parameters<typeof buildCapacity>[0] = {
  machineId: "machine-1234",
  kind: "server",
  optIn: true,
  now: NOW,
  limits: { max_lanes: 2, max_swap_pct: 60, min_mem_avail_mb: 3072, lane_mem_limit_mb: 4608 },
  limitsSource: "default",
  verdict: yes,
  working: 1,
  queuedHere: null,
  machine: {
    hostname: "box",
    platform: "linux",
    cpus: 8,
    load1: 1.5,
    memTotalMb: 16000,
    memAvailableMb: 8000,
    gpus: [],
  },
  heavyLock: { tab: "loki~1", since: new Date(NOW).toISOString() },
  laneMemory: [{ tab: "loki~1", heldBytes: 512 * MB, capBytes: 4608 * MB }],
};

check("what nobody read is null, never zero; the lock alone holds nothing", () => {
  const got = buildCapacity(readings);
  assert.deepEqual(got.swap, { total_mb: null, used_pct: null });
  assert.deepEqual(got.disk, { free_gb: null, used_pct: null });
  assert.equal(got.gpu, null);
  assert.equal(got.lanes.queued_here, null);
  assert.deepEqual(got.admit, { ok: true, reason: null });
  assert.equal(got.heavy_lock?.tab, "loki~1");
  assert.deepEqual(got.lane_mem, [{ tab: "loki~1", run_id: null, rss_mb: 512, limit_mb: 4608 }]);
  assert.deepEqual(parseCapacity(JSON.parse(JSON.stringify(got))), got);
});

check("a snapshot with words for a reason, or another version, is not one", () => {
  const good = buildCapacity(readings);
  assert.equal(parseCapacity({ ...good, admit: { ok: false, reason: "too busy" } }), null);
  assert.equal(parseCapacity({ ...good, v: 2 }), null);
  assert.equal(parseCapacity(undefined), null);
});

const fakeTimers = () => {
  const set: number[] = [];
  let pending: (() => void) | null = null;
  return {
    set,
    fire: () => {
      const fn = pending;
      pending = null;
      fn?.();
    },
    timers: {
      set: (fn: () => void, ms: number) => {
        set.push(ms);
        pending = fn;
        return fn;
      },
      clear: () => {
        pending = null;
      },
    },
  };
};

check("the next heartbeat: 30 s while work waits, five minutes otherwise", () => {
  const t = fakeTimers();
  let pushes = 0;
  const schedule = createHeartbeatSchedule(() => pushes++, t.timers);
  schedule.arm(null);
  schedule.arm(2);
  schedule.arm(0);
  assert.deepEqual(t.set, [RUNNER_HEARTBEAT_MS, RUNNER_QUEUED_PUSH_MS, RUNNER_HEARTBEAT_MS]);
  t.fire();
  assert.equal(pushes, 1);
  schedule.arm(1);
  schedule.stop();
  t.fire();
  assert.equal(pushes, 1);
});

check("after a heartbeat that did not arrive the next one follows soon", () => {
  const t = fakeTimers();
  const schedule = createHeartbeatSchedule(() => undefined, t.timers);
  schedule.arm(null, 1);
  schedule.arm(null, 2);
  schedule.arm(null, 3);
  schedule.arm(null, 4);
  schedule.arm(null, 40);
  // While work waits the steady pace is already 30 s: never slower than that.
  schedule.arm(2, 4);
  // One that arrived ends it.
  schedule.arm(null, 0);
  assert.deepEqual(t.set, [
    5_000,
    15_000,
    30_000,
    60_000,
    60_000,
    RUNNER_QUEUED_PUSH_MS,
    RUNNER_HEARTBEAT_MS,
  ]);
});

check("three lost heartbeats in a row do not show a working computer as offline", () => {
  // The fourth attempt leaves before the server stops believing the last one
  // that arrived. Before the retry the second attempt already came too late.
  const [first, second, third] = RUNNER_PUSH_RETRY_MS;
  assert.ok(
    RUNNER_HEARTBEAT_MS + first + second + third + 12_000 * 4 < RUNNER_OFFLINE_THRESHOLD_MS,
  );
  assert.ok(
    RUNNER_HEARTBEAT_MS * 2 > RUNNER_OFFLINE_THRESHOLD_MS,
    "a whole cadence later was past the threshold",
  );
});

check("a changed admit pushes at once, an unchanged one does not", () => {
  let pushes = 0;
  const tracker = createAdmitTracker(() => pushes++);
  tracker.observe({ ok: true, reason: null });
  assert.equal(pushes, 0);
  tracker.sent({ ok: true, reason: null });
  tracker.observe({ ok: true, reason: null });
  assert.equal(pushes, 0);
  tracker.observe({ ok: false, reason: "mem_low" });
  tracker.observe({ ok: false, reason: "mem_low" });
  assert.equal(pushes, 1);
  tracker.observe({ ok: false, reason: "lanes_full" });
  tracker.observe({ ok: true, reason: null });
  assert.equal(pushes, 3);
});

console.log(`✓ capacity: ${n} checks`);
