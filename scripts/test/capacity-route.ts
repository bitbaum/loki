/**
 * POST /api/control/runtime-state with `capacity`: kept on the snapshot and
 * mirrored into the machine's row; a bad one is left out and the heartbeat
 * still lands. The route is bundled with its database seams replaced.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import { build } from "esbuild";
import { buildCapacity } from "../../src/lib/capacity/snapshot";

type Written = { machine?: { hostname: string; capacity?: Record<string, unknown> } };
type Seen = {
  machineId: string;
  info?: { capacity?: Record<string, unknown> };
  aiTools?: { id: string }[];
};
const state = {
  snapshots: [] as Written[],
  seen: [] as Seen[],
  counted: [] as { channel: string; addressedOnly: boolean }[],
};

const noop = (...names: string[]) => names.map((n) => `export async function ${n}() {}`).join("\n");
const mocks: Record<string, string> = {
  "@/lib/session": `
    export async function getApiUserId() { return 'u1'; }
    export async function getPersonSessionUserId() { return 'u1'; }
    export async function resolveSessionCaller() { return { viaToken: false }; }`,
  "@/db/queries/runtime-snapshots": `
    export async function upsertRuntimeSnapshotIfNewer(input) { state.snapshots.push(input); }
    export async function getRuntimeSnapshot() { return null; }`,
  "@/db/queries/machines": `
    export async function seeMachine(i) { state.seen.push(i); }
    export async function machineNeedsHostKey() { return false; }
    export async function machineHostKeyMatches() { return false; }
    export async function getOwnMachine() { return null; }`,
  "@/db/queries/pending-commands":
    "export async function countQueuedForMachine(i) { state.counted.push(i); return 3; }",
  "@/db/queries/control-audit-events": noop("recordLevelChanges"),
  "@/db/queries/project-states": noop(
    "getProjectState",
    "getProjectStatesByUserId",
    "persistProjectRuntimeIfNewer",
    "persistProjectSessionIfNewer",
  ),
  "@/db/queries/user-projects": noop("recordSessionHandoffChangelog"),
  "@/db/queries/session-handoffs": noop("keepSessionHandoff"),
  "@/db/queries/orchestration-runs": noop(
    "getLatestRunForProjectKey",
    "closeRunsEndedByRunnerRestart",
  ),
  "@/db/queries/run-events": noop("emitRunEvent"),
  "@/lib/in-flight/local-git-store": "export function rememberLocalGitState() {}",
  "@/lib/runtime": "export function isRuntimeAvailable() { return false; }",
  "@/lib/sse-bus": "export function emitStateChanged() {}",
  "@/lib/prompt-queue-mirror": "export function writePromptQueueMirror() {}",
  "@/lib/orchestration/close-sweep": noop("closeOpenRunsForProject", "closeOpenRunBySessionTab"),
  "@/lib/alerts/tool-limits": noop("alertToolLimits"),
  "@/lib/alerts/session-ended": noop("alertUnexpectedSessionEnds"),
  "@/lib/alerts/session-notices": noop("alertSessionNotices"),
  "@/lib/alerts/session-asks": noop("tellSessionAsks"),
  "@/lib/budget-switch-run": "export function switchForBudgetSoon() {}",
  "@/lib/handoff/run": noop("handOffStoppedWork"),
  "@/lib/machines/cleanup-access": "export function mayCleanMachine() { return false; }",
  "@/lib/machines/limits-store": noop("readMachineLimits"),
  "@/lib/runs/follow-up-run": "export function followUpSoon() {}",
};

const capacity = buildCapacity({
  machineId: "made-up-by-runner",
  kind: "server",
  optIn: true,
  now: Date.now(),
  limits: { max_lanes: 2, max_swap_pct: 60, min_mem_avail_mb: 3072, lane_mem_limit_mb: 4608 },
  limitsSource: "default",
  verdict: { admit: true },
  working: 0,
  queuedHere: null,
  machine: {
    hostname: "box",
    platform: "linux",
    cpus: 8,
    load1: 1,
    memTotalMb: 16000,
    memAvailableMb: 8000,
    gpus: [],
  },
  heavyLock: null,
  laneMemory: [],
});
const machine = { hostname: "box", cpus: 8, memTotalMb: 16000, memAvailableMb: 8000 };

async function main() {
  const bundled = await build({
    entryPoints: ["src/app/api/control/runtime-state/route.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "seams",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) =>
            mocks[args.path] ? { path: args.path, namespace: "mock" } : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
            contents: mocks[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  const mod = { exports: {} as { POST: (req: unknown) => Promise<Response> } };
  vm.runInNewContext(bundled.outputFiles[0]!.text, {
    module: mod,
    exports: mod.exports,
    require: createRequire(import.meta.url),
    state,
    console,
    process,
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
  });
  const post = async (body: Record<string, unknown>) => {
    const res = await mod.exports.POST(
      new Request("http://localhost/api/control/runtime-state", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ openTabs: [], machineId: "machine-1234", machine, ...body }),
      }),
    );
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };

  const good = await post({ capacity });
  assert.equal(good.status, 200);
  assert.equal(good.json.queued_for_machine, 3);
  assert.equal(state.snapshots[0]!.machine?.capacity?.machine_id, "machine-1234");
  assert.equal(state.seen[0]!.info?.capacity?.machine_id, "machine-1234");
  console.log("  ✓ capacity is kept on the snapshot and on the machine");

  const bad = await post({ capacity: { ...capacity, admit: { ok: false, reason: "words" } } });
  assert.equal(bad.status, 200);
  assert.equal(state.snapshots[1]!.machine?.hostname, "box");
  assert.equal(state.snapshots[1]!.machine?.capacity, undefined);
  assert.equal(state.seen[1]!.info?.capacity, undefined);
  console.log("  ✓ a bad snapshot is left out and the heartbeat still lands");

  const old = await post({});
  assert.equal(old.status, 200);
  assert.equal("queued_for_machine" in old.json, false);
  assert.equal(state.counted.length, 2);
  console.log("  ✓ a runner that sends none is answered as before");

  const server = await post({
    role: "server",
    capacity,
    providerInventory: [
      { id: "claude", label: "Claude Code", installed: true, auth: "login", healthy: true },
    ],
  });
  assert.equal(server.json.queued_for_machine, 3);
  assert.equal(state.seen.at(-1)!.info?.capacity?.machine_id, "machine-1234");
  assert.equal(state.counted.at(-1)!.addressedOnly, true);
  assert.equal(state.seen.at(-1)!.aiTools?.[0]?.id, "claude", "its AI tools are on its own row");
  console.log("  ✓ a server the person added is mirrored to its row only");
  console.log("✓ capacity-route");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
