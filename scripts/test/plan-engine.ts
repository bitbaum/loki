/**
 * Loki's adapter over `@bitbaum/ai-kit/plan-keys` — the vendor-capped key a
 * paid pass's engine time runs on. The key rules themselves (limit, no
 * calendar reset, expiry, per-app names, retiring, funding) are pinned in
 * ai-kit's own tests; this file pins what is Loki's:
 * - keys are named for "loki" and use OPENROUTER_MANAGEMENT_KEY;
 * - a grant asks for the plan's engine time PLUS what was left (early renewal);
 * - the new key is stored, then the older ones retired, then funding checked;
 * - a key that could not be stored is switched off, never left live;
 * - Free gets no key and nothing carried;
 * - a lapse retires every key and removes the provider row;
 * - builds reach Claude Code through OpenRouter on an `sk-or-` key.
 *
 * Run: npx tsx scripts/test/plan-engine.ts
 */
import assert from "node:assert/strict";
import { claudeCodeGatewayEnv, OPENROUTER_ANTHROPIC_BASE } from "@bitbaum/ai-kit/plan-keys";
import { endPlanEngine, grantPlanEngine, lokiPlanKeys } from "@/lib/plan-engine/grant";
import { planEngineUsd } from "@/lib/plan";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const USER = "11111111-1111-4111-8111-111111111111";
const END = new Date("2027-01-06T00:00:00Z");

async function main() {
  console.log("plan-engine:");

  await check("Loki's keys are named for loki and use OPENROUTER_MANAGEMENT_KEY", () => {
    assert.deepEqual(
      lokiPlanKeys({ OPENROUTER_MANAGEMENT_KEY: "sk-or-mgmt" } as NodeJS.ProcessEnv),
      {
        managementKey: "sk-or-mgmt",
        app: "loki",
      },
    );
    assert.equal(lokiPlanKeys({} as NodeJS.ProcessEnv).managementKey, undefined);
  });

  await check(
    "grant: engine time plus what was left; store, retire older, check funding",
    async () => {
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
          checkFunding: async () => void calls.push("funding"),
        },
      );
      assert.ok(r.ok);
      assert.equal(limit, planEngineUsd("pro") + 3.25);
      assert.deepEqual(calls, ["create", "store", "retire:new", "funding"]);
    },
  );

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
        checkFunding: async () => assert.fail("no funding check without a stored key"),
      },
    );
    assert.equal(r.ok, false);
    assert.deepEqual(calls, ["retire:null"]);
  });

  await check("grant on Free: no key asked for, nothing carried", async () => {
    let asked = false;
    let limit = -1;
    const r = await grantPlanEngine(
      { userId: USER, plan: "free", grantId: "g4", expiresAt: END },
      {
        leftover: async () => {
          asked = true;
          return 9;
        },
        create: async (i) => {
          limit = i.limitUsd;
          return { ok: false, reason: "no-allowance", detail: "none" };
        },
        store: async () => assert.fail("nothing to store"),
        retire: async () => ({ retired: 0 }),
      },
    );
    assert.equal(r.ok, false);
    assert.equal(asked, false, "nothing carried onto a plan with no engine time");
    assert.equal(limit, 0);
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
    assert.deepEqual(claudeCodeGatewayEnv("sk-or-v1-user"), {
      ANTHROPIC_BASE_URL: OPENROUTER_ANTHROPIC_BASE,
      ANTHROPIC_AUTH_TOKEN: "sk-or-v1-user",
      ANTHROPIC_API_KEY: "",
    });
  });

  console.log(`\nplan-engine: ${passed} passed`);
}

void main();
