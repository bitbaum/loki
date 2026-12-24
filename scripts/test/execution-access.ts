/**
 * Inline tests for multitenant execution routing.
 * Run: npx tsx scripts/test/execution-access.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSwitchPolicy, presetPolicy, switchModeFor } from "../../src/lib/switch-policy";
import { EXECUTION_STATUS, describeExecutionStatus } from "@/lib/execution-status";
import {
  decideQueuedExecution,
  offlineFallbackChannel,
  requestedDispatchChannel,
  withNamedComputer,
  type ExecutionAccess,
} from "@/lib/execution-access";

function access(input: {
  cloudBuilderAllowed: boolean;
  cloud?: boolean;
  local?: boolean;
}): ExecutionAccess {
  return {
    userId: "user-test",
    cloudBuilderAllowed: input.cloudBuilderAllowed,
    presence: {
      cloud: input.cloud ?? false,
      local: input.local ?? false,
      any: Boolean(input.cloud || input.local),
    },
  };
}

const founderCloud = decideQueuedExecution(access({ cloudBuilderAllowed: true, cloud: true }), {
  defaultChannel: "cloud",
});
if (!founderCloud.ok || founderCloud.channel !== "cloud" || founderCloud.runnerConnected !== true) {
  throw new Error("founder cloud routing");
}

const founderCloudOffline = decideQueuedExecution(access({ cloudBuilderAllowed: true }), {
  defaultChannel: "cloud",
});
if (
  !founderCloudOffline.ok ||
  founderCloudOffline.channel !== "cloud" ||
  founderCloudOffline.runnerConnected !== false
) {
  throw new Error("founder cloud offline queue");
}

// "Only my machines" (R928): work waits for the person's own computer, whatever
// the cloud could do, and goes there only when they asked for the cloud.
const both = access({ cloudBuilderAllowed: true, cloud: true });
const mineOnly = decideQueuedExecution(both, {
  project: { gitUrl: "https://github.com/a/b" },
  offlineFallback: "cloud",
  start: true,
  onlyMine: true,
});
assert.ok(mineOnly.ok && mineOnly.channel === "local" && !mineOnly.runnerConnected);
const askedForCloud = decideQueuedExecution(both, { requestedChannel: "cloud", onlyMine: true });
assert.ok(askedForCloud.ok && askedForCloud.channel === "cloud");
const stop = decideQueuedExecution(both, { defaultChannel: "cloud", onlyMine: true });
assert.ok(stop.ok && stop.channel === "cloud", "stopping something open is not a start");
assert.equal(
  switchModeFor({ ...presetPolicy("automatic", ["claude"]), onlyMine: true }, { machine: "cloud" }),
  "ask",
);
assert.equal(parseSwitchPolicy({ onlyMine: true }).onlyMine, true);

const tenantLocal = decideQueuedExecution(access({ cloudBuilderAllowed: false, local: true }), {
  defaultChannel: "cloud",
});
if (!tenantLocal.ok || tenantLocal.channel !== "local" || tenantLocal.runnerConnected !== true) {
  throw new Error("tenant reroutes to local builder");
}

const tenantNoBuilder = decideQueuedExecution(access({ cloudBuilderAllowed: false }), {
  defaultChannel: "cloud",
});
if (
  tenantNoBuilder.ok ||
  tenantNoBuilder.status !== 409 ||
  tenantNoBuilder.code !== "builder-required"
) {
  throw new Error("tenant without builder must not queue into the void");
}

const tenantExplicitCloud = decideQueuedExecution(
  access({ cloudBuilderAllowed: false, local: true }),
  { requestedChannel: "cloud" },
);
if (
  tenantExplicitCloud.ok ||
  tenantExplicitCloud.status !== 403 ||
  tenantExplicitCloud.code !== "cloud-builder-private"
) {
  throw new Error("tenant explicit cloud must be blocked");
}

// What inject-core REQUESTS: a lock or a stored choice, never the cloud
// floor. Passing the floor as the request turned every fresh account's first
// dispatch into a 403 with Loki Desktop connected (2026-10-20).
if (requestedDispatchChannel({ builderPref: null, gitUrl: "https://github.com/x/y" }) !== null)
  throw new Error("nobody chose: nothing is requested");
if (requestedDispatchChannel({ builderPref: "local" }) !== "local")
  throw new Error("a stored choice is requested");
if (requestedDispatchChannel({ builderPref: "hosted" }) !== null)
  throw new Error("hosted is not a channel anyone claims");
const tenantFloor = decideQueuedExecution(access({ cloudBuilderAllowed: false, local: true }), {
  requestedChannel: requestedDispatchChannel({ builderPref: null }),
  defaultChannel: "cloud",
});
if (!tenantFloor.ok || tenantFloor.channel !== "local")
  throw new Error("an unchosen project on a tenant with a computer runs on the computer");
const founderFloor = decideQueuedExecution(access({ cloudBuilderAllowed: true, cloud: true }), {
  requestedChannel: requestedDispatchChannel({ builderPref: null }),
  defaultChannel: "cloud",
});
if (!founderFloor.ok || founderFloor.channel !== "cloud")
  throw new Error("the floor still routes the founder to the cloud");

console.log("✓ execution-access tests passed");

// ── Offline fallback: a preference for a shut laptop does not park the work ─
{
  const CLONEABLE = "https://github.com/bitbaum/loki.git";
  // Preference for this computer, cloneable repo, no lock: may fall through.
  if (offlineFallbackChannel({ gitUrl: CLONEABLE, builderPref: "local" }) !== "cloud") {
    throw new Error("a local preference on a cloneable repo falls through to the cloud");
  }
  // Locked to the laptop (a tree with no repo): never.
  if (offlineFallbackChannel({ dirPath: "/home/g/dev/scratch", builderPref: "local" }) !== null) {
    throw new Error("a locus lock never falls through");
  }
  // Cloud preference: the desktop does not clone on demand, so never.
  if (offlineFallbackChannel({ gitUrl: CLONEABLE }) !== null) {
    throw new Error("cloud work does not fall through to a laptop");
  }

  // Laptop off, cloud on → the cloud takes it and says where it came from.
  const fell = decideQueuedExecution(access({ cloudBuilderAllowed: true, cloud: true }), {
    requestedChannel: "local",
    offlineFallback: "cloud",
  });
  if (
    !fell.ok ||
    fell.channel !== "cloud" ||
    fell.reroutedFrom !== "local" ||
    !fell.runnerConnected
  ) {
    throw new Error("offline local preference falls through to the online cloud");
  }
  // Laptop on → stays put, nothing to report.
  const stays = decideQueuedExecution(
    access({ cloudBuilderAllowed: true, cloud: true, local: true }),
    { requestedChannel: "local", offlineFallback: "cloud" },
  );
  if (!stays.ok || stays.channel !== "local" || stays.reroutedFrom !== undefined) {
    throw new Error("an online preference is honoured");
  }
  // Both off → queues for the chosen one, visibly.
  const both = decideQueuedExecution(access({ cloudBuilderAllowed: true }), {
    requestedChannel: "local",
    offlineFallback: "cloud",
  });
  if (!both.ok || both.channel !== "local" || both.runnerConnected !== false || both.reroutedFrom) {
    throw new Error("no online sibling → queue for the chosen builder");
  }
  // A tenant without cloud access never falls through to the shared box.
  const tenant = decideQueuedExecution(access({ cloudBuilderAllowed: false, cloud: true }), {
    requestedChannel: "local",
    offlineFallback: "cloud",
  });
  if (tenant.ok) throw new Error("tenant without cloud access must not fall through to it");
}
// The project composer falls back the same way. It asked for the decision
// without the fallback, so a project registered from a laptop queued for that
// laptop while it was shut, and the answer named no builder at all
// (2026-11-12: the owner's computer had been offline for a day).
{
  const route = readFileSync("src/app/api/control/tab-inject/route.ts", "utf8");
  if (
    !/offlineFallback: project && !openThere \? offlineFallbackChannel\(project\) : null/.test(
      route,
    )
  )
    throw new Error("the project composer must pass the project's offline fallback");
  if (
    !/dir:\s*reroutedFrom[\s\S]*?\?\s*\(coldStartWorkspaceDir\(project\.name, project\.gitUrl\) \?\? project\.dirPath\)/.test(
      route,
    )
  )
    throw new Error("a rerouted dispatch must not carry the other machine's folder");
  if (!/\.\.\.\(rerouted \? \{ message: rerouted \} : \{\}\)/.test(route))
    throw new Error("the answer must say in a sentence that another builder took the work");
}
console.log("✓ execution-access offline fallback");

// DLE-8: a refused account reads one calm line — no operator vocabulary — and
// the owner-only detail never reaches a non-owner.
{
  const operatorWords = /fleet runner|runner|register-site|studio|private_builder|\bCD\b|\bbox\b/i;
  const refused = decideQueuedExecution(access({ cloudBuilderAllowed: false }), {
    defaultChannel: "cloud",
  });
  if (refused.ok || operatorWords.test(refused.message))
    throw new Error(
      `a refused account must read plain words, got: ${!refused.ok && refused.message}`,
    );
  for (const s of Object.values(EXECUTION_STATUS))
    if (operatorWords.test(s.line)) throw new Error(`${s.code}: operator words in the line`);
  if (describeExecutionStatus("queued-for-loki", { isOwner: false }).detail !== undefined)
    throw new Error("owner detail leaked to a non-owner");
  if (!describeExecutionStatus("queued-for-loki", { isOwner: true }).detail)
    throw new Error("the owner must get the detail");
}
console.log("✓ execution-access: one status, owner-only detail");

// DLE-8: take-over is owner-only, goes through the existing ownership
// transfer (the person stays as an editor), and the kickoff refusal is a
// queue state, not a failure.
{
  const take = readFileSync("src/lib/kickoff/take-over.ts", "utf8");
  if (!/isFleetInfrastructureAllowed\(operatorId\)/.test(take))
    throw new Error("take-over must be owner-only");
  if (!/transferProjectOwnership\(/.test(take) || !/logDebug\(/.test(take))
    throw new Error("take-over must use the existing transfer and be audited");
  const route = readFileSync("src/app/api/admin/queued-builds/route.ts", "utf8");
  if (!/isFleetInfrastructureAllowed\(userId\)/.test(route))
    throw new Error("the queued-builds route must be owner-only");
  const steps = readFileSync("src/lib/kickoff/steps.ts", "utf8");
  if (!/queuedForLoki: true/.test(steps)) throw new Error("kickoff refusal must queue, not fail");
}
console.log("✓ execution-access: take-over wiring");

// R109: the project runs on one named computer, a server that is on. The
// person's laptop is off, and the work still has somewhere to go.
{
  const named = decideQueuedExecution(
    withNamedComputer(access({ cloudBuilderAllowed: true, cloud: true })),
    { requestedChannel: "local", offlineFallback: "cloud" },
  );
  if (!named.ok || named.channel !== "local" || !named.runnerConnected || named.reroutedFrom)
    throw new Error("work for a named computer that is on stays with it");
  const member = decideQueuedExecution(
    withNamedComputer(access({ cloudBuilderAllowed: false })),
    {},
  );
  if (!member.ok || member.channel !== "local")
    throw new Error("a named server is a builder for an account without the cloud");
}
console.log("✓ execution-access: a named computer");
