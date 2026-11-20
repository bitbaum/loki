/**
 * What OpenRouter says is left, in sentences (lib/ai/vendor-balance).
 *
 * The owner, 2026-11-15: "how much you have left for each provider". The
 * cases that matter: free requests left today, credits spent, a key with no
 * limit, an account that never bought credits, and OpenRouter not answering,
 * which must never be drawn as a balance.
 *
 * Run: npx tsx scripts/test/vendor-balance.ts
 */
import assert from "node:assert/strict";
import { openRouterBalance, openRouterBalanceLines } from "@/lib/ai/vendor-balance";

let passed = 0;
const check = async (label: string, fn: () => void | Promise<void>) => {
  await fn();
  passed++;
  console.log(`  ✓ ${label}`);
};

async function main() {
  await check("free requests left, credits spent, and the key's limit", () => {
    const lines = openRouterBalanceLines({
      free_model_daily_requests: { used: 120, limit: 1000 },
      usage_daily: 0,
      usage_weekly: 0.004,
      usage_monthly: 1.5,
      limit_remaining: 8.5,
      is_free_tier: false,
    });
    assert.deepEqual(lines, [
      "Free models: 120 of 1,000 requests used today, 880 left.",
      "Credits spent: $0.00 today · $0.0040 this week · $1.50 this month.",
      "Credits left on this key: $8.50.",
    ]);
  });

  await check("on the 50-a-day tier, the card says what lifts it (OpenRouter's rule)", () => {
    const lines = openRouterBalanceLines({ free_model_daily_requests: { used: 30, limit: 50 } });
    assert.deepEqual(lines, [
      "Free models: 30 of 50 requests used today, 20 left.",
      "Buying $10 of OpenRouter credits once raises the free models to 1,000 requests a day.",
    ]);
  });

  await check("no limit on the key, and an account that never paid", () => {
    const lines = openRouterBalanceLines({ limit_remaining: null, is_free_tier: true });
    assert.deepEqual(lines, [
      "This key has no spending limit of its own.",
      "The account has never bought credits, so only free models answer it.",
    ]);
  });

  await check("no key, or OpenRouter not answering, is no balance at all", async () => {
    assert.equal(await openRouterBalance(undefined), null);
    const down = async () => new Response("nope", { status: 503 });
    assert.equal(await openRouterBalance("k-down", 1, down), null);
    const throws = async (): Promise<Response> => {
      throw new Error("offline");
    };
    assert.equal(await openRouterBalance("k-throws", 2, throws), null);
  });

  await check("asks with the key, and reuses the answer for five minutes", async () => {
    let asked = 0;
    const ok = async (_url: string, init: RequestInit) => {
      asked++;
      assert.equal((init.headers as Record<string, string>).Authorization, "Bearer k-ok");
      return Response.json({ data: { free_model_daily_requests: { used: 1, limit: 50 } } });
    };
    const first = await openRouterBalance("k-ok", 1_000, ok);
    const again = await openRouterBalance("k-ok", 1_000 + 60_000, ok);
    assert.deepEqual(first, again);
    assert.equal(asked, 1);
    await openRouterBalance("k-ok", 1_000 + 6 * 60_000, ok);
    assert.equal(asked, 2);
  });

  console.log(`vendor-balance: ${passed} checks passed`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
