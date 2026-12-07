/**
 * A paid plan's engine time is a key OpenRouter caps — never a counter Loki keeps.
 *
 * Pins (George, 2026-12-07: "be very careful to not have me pay for runaway
 * models"):
 * - no management key → nothing is created and no call is made;
 * - a plan with no engine time → no key and no call;
 * - a pass's key carries `limit` = its engine time, NO monthly reset (a
 *   calendar reset inside a 30-day pass would double it), `expires_at` =
 *   the pass's end, and counts BYOK use in the limit;
 * - a renewal carries over what was left and retires the older key;
 * - a key that could not be stored is switched off, never left live;
 * - a lapse retires every key of that person and removes the provider row;
 * - builds reach Claude Code through OpenRouter on an `sk-or-` key, with the
 *   direct Anthropic variable EMPTY.
 *
 * Run: npx tsx scripts/test/plan-engine.ts
 */
import assert from "node:assert/strict";
import {
  createPlanKey,
  planKeyName,
  planKeyRemaining,
  retirePlanKeys,
} from "@/lib/plan-engine/openrouter-keys";
import { endPlanEngine, grantPlanEngine } from "@/lib/plan-engine/grant";
import { lokiEngineEnv, OPENROUTER_ANTHROPIC_BASE } from "@/lib/plan-engine/build-env";
import { planEngineUsd } from "@/lib/plan";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

type Sent = {
  url: string;
  method: string;
  auth: string | null;
  body: Record<string, unknown> | null;
};
function fakeOpenRouter(reply: (s: Sent) => { status: number; json: unknown }) {
  const sent: Sent[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const s: Sent = {
      url: String(url),
      method: init?.method ?? "GET",
      auth: new Headers(init?.headers).get("authorization"),
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
    };
    sent.push(s);
    const r = reply(s);
    return new Response(JSON.stringify(r.json), { status: r.status });
  }) as typeof fetch;
  return { f, sent };
}

const ENV = { OPENROUTER_MANAGEMENT_KEY: "sk-or-mgmt-test" };
const USER = "11111111-1111-4111-8111-111111111111";
const END = new Date("2027-01-06T00:00:00Z");

async function main() {
  console.log("plan-engine:");

  await check("no management key: nothing created, no call", async () => {
    const { f, sent } = fakeOpenRouter(() => ({ status: 200, json: {} }));
    const r = await createPlanKey(
      { userId: USER, grantId: "g1", limitUsd: 15, expiresAt: END },
      f,
      {},
    );
    assert.deepEqual(r.ok, false);
    assert.equal(!r.ok && r.reason, "not-configured");
    assert.equal(sent.length, 0);
  });

  await check("a plan with no engine time: no key, no call", async () => {
    const { f, sent } = fakeOpenRouter(() => ({ status: 200, json: {} }));
    const r = await createPlanKey(
      { userId: USER, grantId: "g1", limitUsd: 0, expiresAt: END },
      f,
      ENV,
    );
    assert.equal(!r.ok && r.reason, "no-engine-time");
    assert.equal(sent.length, 0);
    assert.equal(planEngineUsd("free"), 0, "Free includes no engine time");
  });

  await check("a pass's key: its limit, no reset, its end date, BYOK counted", async () => {
    const { f, sent } = fakeOpenRouter(() => ({
      status: 201,
      json: { key: "sk-or-v1-user", data: { hash: "h1", limit: 15 } },
    }));
    const r = await createPlanKey(
      { userId: USER, grantId: "g1", limitUsd: 15, expiresAt: END },
      f,
      ENV,
    );
    assert.ok(r.ok);
    assert.equal(sent[0]!.url, "https://openrouter.ai/api/v1/keys");
    assert.equal(sent[0]!.method, "POST");
    assert.equal(sent[0]!.auth, "Bearer sk-or-mgmt-test");
    assert.deepEqual(sent[0]!.body, {
      name: planKeyName(USER, "g1"),
      limit: 15,
      limit_reset: null,
      include_byok_in_limit: true,
      expires_at: END.toISOString(),
    });
  });

  await check("OpenRouter's refusal comes back in its own words, no key", async () => {
    const { f } = fakeOpenRouter(() => ({
      status: 402,
      json: { error: { message: "Insufficient credits" } },
    }));
    const r = await createPlanKey(
      { userId: USER, grantId: "g1", limitUsd: 15, expiresAt: END },
      f,
      ENV,
    );
    assert.equal(!r.ok && r.detail, "Insufficient credits");
  });

  await check("retire: only this person's live keys, never the one kept", async () => {
    const { f, sent } = fakeOpenRouter((s) =>
      s.method === "GET"
        ? {
            status: 200,
            json: {
              data: [
                { name: planKeyName(USER, "old"), hash: "old", disabled: false },
                { name: planKeyName(USER, "new"), hash: "new", disabled: false },
                { name: planKeyName(USER, "gone"), hash: "gone", disabled: true },
                { name: "loki-plan:22222222-2222-4222-8222-222222222222:x", hash: "other" },
              ],
            },
          }
        : { status: 200, json: { data: {} } },
    );
    const r = await retirePlanKeys(USER, "new", f, ENV);
    assert.deepEqual(r, { retired: 1 });
    const patched = sent.filter((s) => s.method === "PATCH");
    assert.deepEqual(
      patched.map((s) => s.url),
      ["https://openrouter.ai/api/v1/keys/old"],
    );
    assert.deepEqual(patched[0]!.body, { disabled: true });
  });

  await check("what is left is read from OpenRouter on the person's own key", async () => {
    const { f, sent } = fakeOpenRouter(() => ({
      status: 200,
      json: { data: { limit: 15, limit_remaining: 11.2, expires_at: END.toISOString() } },
    }));
    const left = await planKeyRemaining("sk-or-v1-user", f);
    assert.deepEqual(left, { limitUsd: 15, remainingUsd: 11.2, expiresAt: END.toISOString() });
    assert.equal(sent[0]!.auth, "Bearer sk-or-v1-user");
  });

  await check("grant: the plan's engine time plus what was left; older key retired", async () => {
    const calls: string[] = [];
    let limit = 0;
    const r = await grantPlanEngine(
      { userId: USER, plan: "pro", grantId: "g2", expiresAt: END },
      {
        leftover: async () => 3.25,
        create: async (i) => {
          limit = i.limitUsd;
          calls.push("create");
          return { ok: true, key: "sk-or-v1-new", hash: "new", limitUsd: i.limitUsd };
        },
        store: async () => void calls.push("store"),
        retire: async (_u, keep) => {
          calls.push(`retire:${keep}`);
          return { retired: 1 };
        },
      },
    );
    assert.ok(r.ok);
    assert.equal(limit, planEngineUsd("pro") + 3.25);
    assert.deepEqual(calls, ["create", "store", "retire:new"]);
  });

  await check("grant: a key that could not be stored is switched off, not left live", async () => {
    const calls: string[] = [];
    const r = await grantPlanEngine(
      { userId: USER, plan: "personal", grantId: "g3", expiresAt: END },
      {
        leftover: async () => 0,
        create: async (i) => ({ ok: true, key: "sk-or-v1-x", hash: "x", limitUsd: i.limitUsd }),
        store: async () => {
          throw new Error("database down");
        },
        retire: async (_u, keep) => {
          calls.push(`retire:${keep}`);
          return { retired: 1 };
        },
      },
    );
    assert.equal(r.ok, false);
    assert.deepEqual(calls, ["retire:null"]);
  });

  await check("grant on Free: no key, nothing carried", async () => {
    let asked = false;
    const r = await grantPlanEngine(
      { userId: USER, plan: "free", grantId: "g4", expiresAt: END },
      {
        leftover: async () => {
          asked = true;
          return 9;
        },
        create: createPlanKeyOffline,
        store: async () => assert.fail("nothing to store"),
        retire: async () => ({ retired: 0 }),
      },
    );
    assert.equal(!r.ok && r.reason, "no-engine-time");
    assert.equal(asked, false);
  });

  await check("lapse: every key retired and the provider row removed", async () => {
    const calls: string[] = [];
    await endPlanEngine(USER, {
      retire: async (_u, keep) => {
        calls.push(`retire:${keep}`);
        return { retired: 2 };
      },
      forget: async () => void calls.push("forget"),
    });
    assert.deepEqual(calls, ["retire:null", "forget"]);
  });

  await check("builds: an sk-or key goes through OpenRouter, direct Anthropic left empty", () => {
    assert.deepEqual(lokiEngineEnv("sk-or-v1-user"), [
      { env: "ANTHROPIC_BASE_URL", value: OPENROUTER_ANTHROPIC_BASE },
      { env: "ANTHROPIC_AUTH_TOKEN", value: "sk-or-v1-user" },
      { env: "ANTHROPIC_API_KEY", value: "" },
    ]);
    assert.equal(OPENROUTER_ANTHROPIC_BASE.endsWith("/v1"), false, "Claude Code appends /v1");
    assert.deepEqual(lokiEngineEnv("sk-ant-api03-x"), [
      { env: "ANTHROPIC_API_KEY", value: "sk-ant-api03-x" },
    ]);
    assert.deepEqual(lokiEngineEnv(null), []);
    assert.deepEqual(lokiEngineEnv("  "), []);
  });

  console.log(`\nplan-engine: ${passed} passed`);
}

/** The real createPlanKey with no management key and no network: refuses on its own. */
const createPlanKeyOffline: typeof createPlanKey = (input) =>
  createPlanKey(input, (async () => assert.fail("no call expected")) as typeof fetch, ENV);

void main();
