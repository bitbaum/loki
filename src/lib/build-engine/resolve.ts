import { getUserById } from "@/db/queries/users";
import { countRunsOnEngine, monthStart } from "@/db/queries/build-allowance";
import { lokiKeyCapReached } from "@/db/queries/loki-key-spend";
import { isOperatorUser } from "@/lib/auth/operator";
import { isDemoUserId } from "@/lib/demo-guard";
import { DEMO_DENIAL_COPY } from "@/config/demo";
import { getOwnModelKey } from "@/db/queries/user-model-keys";
import { PLAN_VENDOR_ID } from "@/config/model-vendors";
import { readFreeBuildEngine, type FreeBuildEngine } from "./free-engine";
import { buildAllowance, RUN_ENGINE, type BuildAllowance, type RunEngine } from "./allowance";

export type ResolvedRunEngine =
  | { ok: true; choice: "own"; engine: typeof RUN_ENGINE.OWN; allowance: null }
  | {
      ok: true;
      choice: "loki";
      engine: RunEngine;
      allowance: BuildAllowance;
      /** The operator asked for Loki's key, the month's cap is reached, and
       *  the run goes on their own engine instead. */
      fellBackToOwn?: true;
    }
  | { ok: false; choice: "loki"; engine: null; allowance: BuildAllowance; message: string };

/** The person's own plan key: made when a pass is paid (lib/plan-engine). */
export async function hasPlanKey(userId: string): Promise<boolean> {
  return !!(await getOwnModelKey(userId, PLAN_VENDOR_ID))?.apiKey;
}

const none = (reason: string): BuildAllowance => ({
  engine: null,
  welcomeLeft: 0,
  planLeft: 0,
  reason,
});

/**
 * The engine this account's NEXT build runs on. "own" (the default) is the
 * person's sign-in or a key marked for building: nothing to count, nothing
 * to refuse. "loki" is what Loki offers, with ONE monthly cap on everything
 * that costs Loki money (config/welcome-changes.ts LOKI_KEY_MONTHLY_CAP_CHF):
 *
 * - the operator (lib/auth/operator.ts): Loki's key while the cap has room,
 *   their own engine (the box's subscription) once it has none — never a
 *   hard stop;
 * - a subscriber: the plan's builds, on their own plan key, which the vendor
 *   caps at what the pass includes, while the month's cap has room;
 * - anyone with welcome builds left and a confirmed address: free models, on a key that cannot spend
 *   (free-engine.ts). Never Loki's paid key. With none available, refused
 *   with the way forward: their own sign-in or key;
 * - the demo tenant: never Loki's key (config/demo.ts is read-only).
 *
 * This answers from what is recorded; the dispatch then RESERVES the run's
 * cost under a lock (db/queries/loki-key-spend.ts), which is what actually
 * holds the cap against concurrent starts. One reader for the dispatch gate,
 * the settings screen and the box.
 */
export async function resolveRunEngine(
  userId: string,
  now = new Date(),
  deps: {
    free?: () => Promise<FreeBuildEngine>;
    hasPlanKey?: (userId: string) => Promise<boolean>;
  } = {},
): Promise<ResolvedRunEngine> {
  const user = await getUserById(userId);
  if (!user || user.buildEngine !== "loki")
    return { ok: true, choice: "own", engine: RUN_ENGINE.OWN, allowance: null };
  if (await isDemoUserId(userId)) {
    const message = DEMO_DENIAL_COPY.spend;
    return { ok: false, choice: "loki", engine: null, allowance: none(message), message };
  }
  const capReached = await lokiKeyCapReached(now);
  if (isOperatorUser(user)) {
    const allowance: BuildAllowance = {
      engine: null,
      welcomeLeft: 0,
      planLeft: 0,
      reason: null,
    };
    return capReached
      ? { ok: true, choice: "loki", engine: RUN_ENGINE.OWN, allowance, fellBackToOwn: true }
      : { ok: true, choice: "loki", engine: RUN_ENGINE.LOKI_OPERATOR, allowance };
  }
  const [welcomeFree, welcomePaid, planUsedThisMonth, free, planKey] = await Promise.all([
    countRunsOnEngine(userId, RUN_ENGINE.FREE_WELCOME),
    countRunsOnEngine(userId, RUN_ENGINE.LOKI_WELCOME),
    countRunsOnEngine(userId, RUN_ENGINE.LOKI_PLAN, monthStart(now)),
    (deps.free ?? readFreeBuildEngine)(),
    // A key that cannot be read is no key: a plan build never falls to Loki's.
    (deps.hasPlanKey ?? hasPlanKey)(userId).catch(() => false),
  ]);
  const allowance = buildAllowance({
    account: {
      plan: user.plan,
      planStatus: user.planStatus ?? null,
      planExpiresAt: user.planExpiresAt ?? null,
    },
    welcomeUsed: welcomeFree + welcomePaid,
    confirmed: Boolean(user.emailVerified || user.orangecatActorId),
    free: free.state,
    planKey,
    planUsedThisMonth,
    capReached,
    now,
  });
  if (allowance.engine) return { ok: true, choice: "loki", engine: allowance.engine, allowance };
  return { ok: false, choice: "loki", engine: null, allowance, message: allowance.reason! };
}
