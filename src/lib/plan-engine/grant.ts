import { PLAN_DEFAULT_MODEL, PLAN_VENDOR_ID } from "@/config/model-vendors";
import type { Plan } from "@/db/schema/users";
import { planEngineUsd } from "@/lib/plan";
import {
  createPlanKey,
  planKeyRemaining,
  retirePlanKeys,
  type PlanKeyOutcome,
} from "./openrouter-keys";

/**
 * A paid pass landed: give the person the engine time it includes.
 *
 * Creates the pass's own capped OpenRouter key (openrouter-keys.ts), stores
 * it sealed as their "Your plan" provider (vendor `plan`, after their own
 * keys), then switches off any older plan key so only one is ever live.
 * Never throws: a pass is already paid and recorded when this runs, so a
 * vendor hiccup is logged and reported, not turned into a failed payment.
 * Without the management key nothing is created — the plan still lifts the
 * project limit, and no paid engine can run.
 */
export async function grantPlanEngine(
  input: { userId: string; plan: Plan; grantId: string; expiresAt: Date },
  deps: {
    create?: typeof createPlanKey;
    retire?: typeof retirePlanKeys;
    store?: (userId: string, key: string) => Promise<void>;
    /** USD still unspent on the live plan key: an early renewal keeps what was paid for. */
    leftover?: (userId: string) => Promise<number>;
  } = {},
): Promise<PlanKeyOutcome> {
  const create = deps.create ?? createPlanKey;
  const retire = deps.retire ?? retirePlanKeys;
  const store = deps.store ?? storePlanKey;
  const leftover = deps.leftover ?? leftoverOnPlanKey;
  const included = planEngineUsd(input.plan);
  // Carried only onto a plan that includes engine time: a pass with none gets no key at all.
  const carried = included > 0 ? await leftover(input.userId).catch(() => 0) : 0;
  const made = await create({
    userId: input.userId,
    grantId: input.grantId,
    limitUsd: Math.round((included + carried) * 100) / 100,
    expiresAt: input.expiresAt,
  }).catch((e: unknown): PlanKeyOutcome => ({
    ok: false,
    reason: "vendor",
    detail: e instanceof Error ? e.message : String(e),
  }));
  if (!made.ok) {
    if (made.reason !== "no-engine-time") {
      console.error(`[plan-engine] no engine key for ${input.userId}: ${made.detail}`);
    }
    return made;
  }
  try {
    await store(input.userId, made.key);
  } catch (e) {
    // Stored nowhere = usable nowhere: switch the new key off rather than leave it live.
    console.error(`[plan-engine] could not store the key for ${input.userId}:`, e);
    await retire(input.userId, null).catch(() => undefined);
    return { ok: false, reason: "vendor", detail: "The engine key could not be stored." };
  }
  const old = await retire(input.userId, made.hash).catch((e: unknown) => ({ error: String(e) }));
  if ("error" in old) console.error(`[plan-engine] older keys not retired: ${old.error}`);
  return made;
}

/** A pass lapsed: no plan key stays live, and the provider row goes. */
export async function endPlanEngine(
  userId: string,
  deps: { retire?: typeof retirePlanKeys; forget?: (userId: string) => Promise<void> } = {},
): Promise<void> {
  const retire = deps.retire ?? retirePlanKeys;
  const forget = deps.forget ?? forgetPlanKey;
  const r = await retire(userId, null).catch((e: unknown) => ({ error: String(e) }));
  if ("error" in r)
    console.error(`[plan-engine] lapsed keys not retired for ${userId}: ${r.error}`);
  await forget(userId).catch((e: unknown) => console.error("[plan-engine] row not removed:", e));
}

async function storePlanKey(userId: string, key: string): Promise<void> {
  const { saveOwnModel } = await import("@/db/queries/user-model-keys");
  await saveOwnModel(userId, { vendor: PLAN_VENDOR_ID, apiKey: key, model: PLAN_DEFAULT_MODEL });
}

async function leftoverOnPlanKey(userId: string): Promise<number> {
  const { getOwnModelKey } = await import("@/db/queries/user-model-keys");
  const live = await getOwnModelKey(userId, PLAN_VENDOR_ID);
  if (!live?.apiKey) return 0;
  const left = await planKeyRemaining(live.apiKey);
  return left?.remainingUsd ?? 0;
}

async function forgetPlanKey(userId: string): Promise<void> {
  const { deleteOwnModel } = await import("@/db/queries/user-model-keys");
  await deleteOwnModel(userId, PLAN_VENDOR_ID);
}
