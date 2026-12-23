/**
 * Limits set on Compute reach the runner's own checks, and what the runner
 * does itself before a start waits for memory (R76, R137).
 *
 * Run: npx tsx scripts/test/machine-limits.ts
 */
import assert from "node:assert/strict";
import { limitsEnv, parseMachineLimits } from "@/lib/machines/limits";
import { laneLimits, laneMemoryLimits } from "@/lib/agent-execution/lane-admission";
import { boxMemoryCapBytes } from "@/lib/agent-execution/box-watch";
import {
  helperServices,
  planRemedy,
  remedyLine,
  REMEDY_EVERY_MS,
  sanitizeRemedy,
} from "@/lib/agent-execution/memory-remedy";
import { healBrief, LOWER_MEMORY_PLAN } from "@/lib/session-heal";
import { parseMoveStartPayload } from "@/lib/runs/move-start";
import { applyMachineLimits } from "../../desktop/src/main/runner-limits";

const GB = 1024 ** 3;
assert.deepEqual(
  parseMachineLimits({ sessionMemoryGb: 6, swapPercent: 5, workingMax: "3", nope: 1, liveMax: 4 }),
  { sessionMemoryGb: 6, liveMax: 4 },
  "only known limits inside their range",
);
assert.equal(limitsEnv({}).LOKI_BOX_MEMORY_MAX, null);

const env: Record<string, string | undefined> = { LOKI_LANES_WORKING_MAX: "3" };
applyMachineLimits({ sessionMemoryGb: 6, minFreeGb: 2, swapPercent: 80, workingMax: 1 }, env);
assert.equal(boxMemoryCapBytes(env), 6 * GB);
assert.deepEqual(laneMemoryLimits(env), { minAvailableBytes: 2 * GB, maxSwapUsed: 0.8 });
assert.equal(laneLimits(env).workingMax, 1);
applyMachineLimits({}, env);
assert.equal(boxMemoryCapBytes(env), 4.5 * GB, "a limit taken away is the machine's own again");
assert.equal(laneLimits(env).workingMax, 3);
assert.deepEqual(applyMachineLimits({}, env), [], "nothing to say when nothing changed");

const now = Date.parse("2026-12-23T12:00:00Z");
const hold = { reason: "swap-full", detail: "65%, limit 60%" } as const;
const helpers = [
  { unit: "loki-embed", swapMb: 800 },
  { unit: "small", swapMb: 10 },
  { unit: "unread", swapMb: null },
];
assert.deepEqual(planRemedy({ hold, lastAt: null, now, helpers }), { restart: ["loki-embed"] });
assert.equal(planRemedy({ hold, lastAt: now - REMEDY_EVERY_MS / 2, now, helpers }), null);
assert.equal(
  planRemedy({ hold: { reason: "working-full", detail: "" }, lastAt: null, now, helpers }),
  null,
  "a full builder is not short of memory",
);
assert.deepEqual(helperServices({}), ["loki-embed"]);
assert.deepEqual(helperServices({ LOKI_HELPER_SERVICES: "none" }), []);
assert.match(
  remedyLine({ closed: 1, restarted: ["loki-embed"], refused: [] }),
  /closed 1 container no session used, and started loki-embed again\./,
);
assert.equal(sanitizeRemedy({ at: "x", line: "y" }), null);

const brief = (why: "over-memory" | "crash") =>
  healBrief({ tab: "loki", why, at: new Date(now).toISOString() } as never, {
    lastCommit: null,
    uncommitted: [],
  });
assert.ok(brief("over-memory").includes(LOWER_MEMORY_PLAN));
assert.ok(!brief("crash").includes(LOWER_MEMORY_PLAN));
assert.equal(parseMoveStartPayload({ kind: "move_start" }), null);
console.log("machine-limits: ok");
