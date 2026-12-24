/**
 * A person who does not pay costs CHF 0 (owner, 23 Dec 2026): a welcome build
 * gets free models through Loki, and holds no key at all.
 * Run: npx tsx scripts/test/welcome-builds-free.ts
 */
import assert from "node:assert/strict";
import { modelCost } from "@bitbaum/ai-kit";
import {
  freeBuildModels,
  readFreeBuildEngine,
  REQUESTS_FOR_A_BUILD,
} from "../../src/lib/build-engine/free-engine";
import { freeBuildPass, freeRequest, passHolder } from "../../src/lib/build-engine/free-gateway";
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

  const at = (key: string | undefined, fetchImpl: typeof fetch) =>
    readFreeBuildEngine({ env: { NODE_ENV: "test", OPENROUTER_API_KEY: key }, fetchImpl });
  const left = (remaining: number) => ({ data: { free_model_daily_requests: { remaining } } });
  const never = (async () => assert.fail("nothing to ask")) as unknown as typeof fetch;
  assert.equal((await at(undefined, never)).state, "none", "no key set: none, and no call");
  assert.equal((await at("k-refused", answers(401, {}))).state, "none");
  assert.equal((await at("k-silent", answers(200, { data: {} }))).state, "none");
  assert.equal((await at("k-few", answers(200, left(REQUESTS_FOR_A_BUILD - 1)))).state, "none");
  assert.equal((await at("k-down", answers(503, {}))).state, "unknown", "not ready either");
  const offline = (async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
  assert.equal((await at("k-down", offline)).state, "unknown");
  const free = await at("sk-or-chat", answers(200, left(900)));
  assert.ok(free.state === "ready");

  // What each run's builder holds: for a welcome build a pass, never a key.
  process.env.AUTH_SECRET = "test-secret";
  const keys = { userId: "u-1", planKey: "sk-or-plan", lokiKey: "sk-ant-loki", free };
  const holds = (engine: Parameters<typeof unitEngineEnv>[0]["engine"], over = {}) =>
    unitEngineEnv({ engine, ...keys, ...over });
  const welcome = holds(RUN_ENGINE.FREE_WELCOME);
  assert.match(welcome.ANTHROPIC_BASE_URL!, /\/api\/free-build$/);
  assert.equal(passHolder(welcome.ANTHROPIC_AUTH_TOKEN), "u-1");
  for (const [name, value] of Object.entries(welcome)) {
    if (/MODEL$/.test(name)) assert.equal(modelCost(value), "free", name);
    assert.ok(!/^sk-/.test(value), `${name} is no vendor key`);
  }
  assert.deepEqual(holds(RUN_ENGINE.FREE_WELCOME, { free: { state: "unknown" } }), {});
  assert.equal(holds(RUN_ENGINE.LOKI_PLAN).ANTHROPIC_AUTH_TOKEN, "sk-or-plan");
  assert.deepEqual(holds(RUN_ENGINE.LOKI_PLAN, { planKey: null }), {}, "never Loki's instead");
  assert.equal(holds(RUN_ENGINE.LOKI_OPERATOR, { planKey: null }).ANTHROPIC_API_KEY, "sk-ant-loki");

  // A pass is one account's, and cannot be made up or changed to another's.
  const pass = freeBuildPass("u-1")!;
  for (const bad of [null, "", "sk-or-x", pass.replace("u-1", "u-2"), `${pass}x`, `${pass}.x`])
    assert.equal(passHolder(bad), null, String(bad));

  // Whatever the builder asks for, only a free model and unpriced fields go on.
  const own = { name: "Read", input_schema: {} };
  const sent = freeRequest(
    {
      model: "maker/paid-model",
      models: ["maker/paid-model"],
      fallbacks: [{ model: "maker/paid-model" }],
      plugins: [{ id: "web" }],
      provider: { order: ["dear"] },
      service_tier: "priority",
      mcp_servers: [{}],
      messages: [{ role: "user", content: "hi" }],
      max_tokens: 5,
      stream: true,
      tools: [own, { type: "web_search_20250305", name: "web_search" }],
    },
    "maker/one:free",
  );
  assert.deepEqual(sent, {
    model: "maker/one:free",
    messages: [{ role: "user", content: "hi" }],
    max_tokens: 5,
    stream: true,
    tools: [own],
  });
  assert.equal(freeRequest({ model: "x" }, "maker/one:free"), null);
  assert.equal(freeRequest(null, "maker/one:free"), null);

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
