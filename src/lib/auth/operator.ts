/**
 * Who runs THIS Loki instance: one account, named by its user id in the
 * environment. The one question every operator-only power asks — the fleet's
 * org token and new repositories, the box's own builder, Loki's engine key
 * beyond the cap, the whole-server views, plan grants, invitations, the ops
 * page, the founder's env PIN.
 *
 * Pinned to an id in config (LOKI_OPERATOR_USER_ID, or the APP_/COCKPIT_
 * aliases), never to a row's flag. `users.is_default` was the answer until
 * 2026-12-06 (Skif M1): a flag a reseed, a restore or a stray UPDATE can hand
 * to another row, and the row then holds every power listed above. An id in
 * the box's env cannot move with the data.
 *
 * Fail closed: unset or empty means NOBODY is the operator. The deploy
 * checklist (docs/deploy-checklist.md) names the variable; it must be set on
 * the box before this ships, or the operator's own powers switch off with
 * everyone else's.
 *
 * LOKI_OPS_USER_ID (the ops page's own id, lib/ops-auth.ts) is read as a
 * fallback so a box that already set it keeps one answer; when both are set
 * they must agree, and if they do not, nobody is the operator.
 *
 * `is_default` stays a fact about the data — "which row /setup made", the
 * account whose public profile is the landing hero — and is never consulted
 * for a permission.
 */
/** The operator's user id, lower-cased, or "" when not configured (nobody). */
export function configuredOperatorUserId(env: NodeJS.ProcessEnv = process.env): string {
  // Same precedence as lib/brand-env.ts envAlias (APP_, then LOKI_, then
  // COCKPIT_), over the env handed in so a test needs no global state.
  const read = (key: string) =>
    (env[`APP_${key}`] ?? env[`LOKI_${key}`] ?? env[`COCKPIT_${key}`] ?? "").trim().toLowerCase();
  const operator = read("OPERATOR_USER_ID");
  const ops = read("OPS_USER_ID");
  if (operator && ops && operator !== ops) return "";
  return operator || ops;
}

/** Is this id the operator's? Pure on the id and the env; null/undefined is never. */
export function isOperatorId(
  userId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const want = configuredOperatorUserId(env);
  if (!want || !userId) return false;
  return userId.trim().toLowerCase() === want;
}

/** Same question for a row that carries its id (the usual call site). */
export function isOperatorUser(
  user: { id?: string | null } | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isOperatorId(user?.id, env);
}

/** Async form for call sites that used to load the row only to read the flag. */
export async function isOperator(userId: string | null | undefined): Promise<boolean> {
  return isOperatorId(userId);
}

/** The one sentence anyone else sees when an operator-only power refuses them. */
export const OPERATOR_ONLY_REFUSAL = "Only this Loki's operator can do that.";
