/**
 * A person who does not pay costs CHF 0 (owner, 23 Dec 2026): a welcome build
 * gets free models on a key the vendor says cannot spend, and no other key.
 * Run: npx tsx scripts/test/welcome-builds-free.ts
 */
import assert from "node:assert/strict";
import { modelCost } from "@bitbaum/ai-kit";
import {
  FREE_BUILD_KEY_VAR,
  freeBuildModels,
  keyCannotSpend,
  readFreeBuildEngine,
} from "../../src/lib/build-engine/free-engine";
import { unitEngineEnv } from "../../src/lib/build-engine/unit-env";
import { RUN_ENGINE } from "../../src/lib/build-engine/allowance";
import { agentEnvironment } from "../../src/lib/agent-execution/agent-env";
import { agentCredentialEnv } from "../../src/lib/agent-execution/sandbox";

const answers = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

async function main() {
  // The list is the chat chain's configuration, minus anything that costs.
  assert.ok(freeBuildModels().length > 0);
  process.env.LOKI_OPENROUTER_MODELS = "maker/paid-model, maker/one:free, maker/two:free";
  assert.deepEqual(freeBuildModels(), ["maker/one:free", "maker/two:free"]);

  // Only the vendor's own "limit 0" proves a key cannot pay.
  assert.equal(keyCannotSpend({ data: { limit: 0 } }), true);
  for (const data of [
    { limit: null },
    { limit: 5, limit_remaining: 0 },
    { is_free_tier: true },
    {},
  ])
    assert.equal(keyCannotSpend({ data }), false, JSON.stringify(data));
  assert.equal(keyCannotSpend(null), false);

  const at = (key: string | undefined, fetchImpl: typeof fetch) =>
    readFreeBuildEngine({ env: { NODE_ENV: "test", [FREE_BUILD_KEY_VAR]: key }, fetchImpl });
  const never = (async () => assert.fail("nothing to ask")) as unknown as typeof fetch;
  assert.equal((await at(undefined, never)).state, "none", "no key set: none, and no call");
  assert.equal((await at("k-credit", answers(200, { data: { limit: null } }))).state, "none");
  assert.equal((await at("k-refused", answers(401, {}))).state, "none");
  assert.equal((await at("k-down", answers(503, {}))).state, "unknown", "not ready either");
  const offline = (async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
  assert.equal((await at("k-down", offline)).state, "unknown");
  const free = await at("sk-or-free", answers(200, { data: { limit: 0 } }));
  assert.ok(free.state === "ready");

  // The chat's own key is never the one handed out.
  assert.equal(
    (await readFreeBuildEngine({ env: { NODE_ENV: "test", OPENROUTER_API_KEY: "sk-or-chat" } }))
      .state,
    "none",
  );

  // What each run's builder holds.
  const keys = { planKey: "sk-or-plan", lokiKey: "sk-ant-loki", free };
  const holds = (engine: Parameters<typeof unitEngineEnv>[0]["engine"], over = {}) =>
    unitEngineEnv({ engine, ...keys, ...over });
  const welcome = holds(RUN_ENGINE.FREE_WELCOME);
  assert.equal(welcome.ANTHROPIC_AUTH_TOKEN, "sk-or-free");
  for (const [name, value] of Object.entries(welcome)) {
    if (/MODEL$/.test(name)) assert.equal(modelCost(value), "free", name);
    assert.ok(!["sk-or-plan", "sk-ant-loki"].includes(value), `${name} is no paid key`);
  }
  assert.deepEqual(holds(RUN_ENGINE.FREE_WELCOME, { free: { state: "unknown" } }), {});
  assert.equal(holds(RUN_ENGINE.LOKI_PLAN).ANTHROPIC_AUTH_TOKEN, "sk-or-plan");
  assert.deepEqual(holds(RUN_ENGINE.LOKI_PLAN, { planKey: null }), {}, "never Loki's instead");
  assert.equal(holds(RUN_ENGINE.LOKI_OPERATOR, { planKey: null }).ANTHROPIC_API_KEY, "sk-ant-loki");
  // Refused, or a marker from before the rule: nothing.
  assert.deepEqual(holds(null), {});
  assert.deepEqual(holds(RUN_ENGINE.LOKI_WELCOME), {});

  // The gateway and the model names reach the agent, on the box and in a sealed lane.
  const unit = { NODE_ENV: "test" as const, PATH: "/bin", LOKI_AGENT_ENV: "allowlist", ...welcome };
  const agent = agentEnvironment(unit, undefined);
  const sealed = agentCredentialEnv(unit);
  for (const [name, value] of Object.entries(welcome)) {
    assert.equal(agent[name], value, `${name} on the box`);
    if (value) assert.equal(sealed[name], value, `${name} in a sealed lane`);
  }

  console.log("welcome-builds-free ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
