import {
  createPlanKey as createKeyAtVendor,
  planFunding,
  planKeyRemaining,
  retirePlanKeys as retireKeysAtVendor,
  type PlanKeyConfig,
  type PlanKeyOutcome,
} from "@bitbaum/ai-kit/plan-keys";
import { newestOfFamily } from "@/lib/models/known-models";
import { modelsAsKnown } from "@/lib/models/store-catalog";
import { PLAN_DEFAULT_MODEL, PLAN_VENDOR_ID } from "@/config/model-vendors";
import type { Plan } from "@/db/schema/users";
import { planEngineUsd } from "@/lib/plan";

/**
 * Loki's adapter over `@bitbaum/ai-kit/plan-keys`: a paid pass's engine time
 * on a key OpenRouter itself caps (limit = the pass's engine time plus what
 * was left, no calendar reset, expires with the pass). The rules live in the
 * package, shared with every app; this file only says where Loki keeps the
 * key (the "Your plan" provider, vendor `plan`, walked after the person's own
 * keys) and that its keys are named for "loki".
 *
 * Inert without OPENROUTER_MANAGEMENT_KEY: no key is created and no paid
 * engine can run. An operator hand-grant comes through here only when the
 * operator ticks "include frontier AI time" (api/system/plan-grant): it
 * brings no money in, so it is never the default.
 */
export const MANAGEMENT_KEY_VAR = "OPENROUTER_MANAGEMENT_KEY";

export function lokiPlanKeys(env: NodeJS.ProcessEnv = process.env): PlanKeyConfig {
  return { managementKey: env[MANAGEMENT_KEY_VAR], app: "loki" };
}

type Create = (input: {
  userId: string;
  grantId: string;
  limitUsd: number;
  expiresAt: Date;
}) => Promise<PlanKeyOutcome>;
type Retire = (
  userId: string,
  keepHash: string | null,
) => Promise<{ retired: number } | { error: string }>;

const createDefault: Create = (input) => createKeyAtVendor(lokiPlanKeys(), input);
const retireDefault: Retire = (userId, keep) => retireKeysAtVendor(lokiPlanKeys(), userId, keep);

/**
 * A paid pass landed: give the person the engine time it includes. Never
 * throws — the pass is already paid and recorded when this runs.
 */
export async function grantPlanEngine(
  input: { userId: string; plan: Plan; grantId: string; expiresAt: Date },
  deps: {
    create?: Create;
    retire?: Retire;
    store?: (userId: string, key: string) => Promise<void>;
    /** USD still unspent on the live plan key: an early renewal keeps what was paid for. */
    leftover?: (userId: string) => Promise<number>;
    /** After a key is made: warn when engine time sold exceeds the prepaid balance. */
    checkFunding?: () => Promise<void>;
  } = {},
): Promise<PlanKeyOutcome> {
  const create = deps.create ?? createDefault;
  const retire = deps.retire ?? retireDefault;
  const store = deps.store ?? storePlanKey;
  const leftover = deps.leftover ?? leftoverOnPlanKey;
  const checkFunding = deps.checkFunding ?? warnIfUnderfunded;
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
    if (made.reason !== "no-allowance") {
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
    return { ok: false, reason: "vendor", detail: "The AI key could not be stored." };
  }
  const old = await retire(input.userId, made.hash).catch((e: unknown) => ({ error: String(e) }));
  if ("error" in old) console.error(`[plan-engine] older keys not retired: ${old.error}`);
  await checkFunding().catch(() => undefined);
  return made;
}

/** A pass lapsed: no plan key stays live, and the provider row goes. */
export async function endPlanEngine(
  userId: string,
  deps: { retire?: Retire; forget?: (userId: string) => Promise<void> } = {},
): Promise<void> {
  const retire = deps.retire ?? retireDefault;
  const forget = deps.forget ?? forgetPlanKey;
  const r = await retire(userId, null).catch((e: unknown) => ({ error: String(e) }));
  if ("error" in r)
    console.error(`[plan-engine] lapsed keys not retired for ${userId}: ${r.error}`);
  await forget(userId).catch((e: unknown) => console.error("[plan-engine] row not removed:", e));
}

/**
 * Engine time sold beyond the prepaid balance would be refused before a
 * person's own limit — say so loudly, so the balance is topped up first.
 */
async function warnIfUnderfunded(): Promise<void> {
  const f = await planFunding(lokiPlanKeys());
  if ("error" in f || f.shortUsd <= 0) return;
  const message = `plan AI time sold ($${f.promisedUsd}) exceeds the OpenRouter balance ($${f.balanceUsd}) by $${f.shortUsd} — top up before it is spent`;
  console.error(`[plan-engine] ${message}`);
  const { logDebug } = await import("@/db/queries/debug-logs");
  await logDebug({ source: "plan-engine", level: "warn", message, meta: f }).catch(() => {});
}

async function storePlanKey(userId: string, key: string): Promise<void> {
  const { saveOwnModel } = await import("@/db/queries/user-model-keys");
  const model = newestOfFamily("sonnet", await modelsAsKnown())?.id ?? PLAN_DEFAULT_MODEL;
  await saveOwnModel(userId, { vendor: PLAN_VENDOR_ID, apiKey: key, model });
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
