/**
 * A paid plan's engine time, as a key OpenRouter itself caps.
 *
 * George's rule (2026-12-07): charge from day one, never a runaway bill. So
 * the ceiling is not a counter in Loki that a bug could skip: each paid pass
 * gets its OWN OpenRouter key, created through OpenRouter's management API,
 * with `limit` = that pass's engine time in USD and `expires_at` = the pass's
 * end. OpenRouter refuses every call past the limit or the date. The platform
 * account behind the keys is prepaid with auto top-up off, so the most any
 * month can cost is the balance George loaded.
 *
 * Why a lifetime limit and not `limit_reset: "monthly"`: a monthly reset is
 * the CALENDAR month (midnight UTC) and a pass is 30 days from payment, so a
 * pass bought on the 20th would get one allowance until the 1st and a fresh
 * one after — up to double. One key per pass with no reset is exactly one.
 * Why a new key per pass: OpenRouter cannot move a key's `expires_at` after
 * creation (its PATCH takes limit, disabled and name — not the date).
 *
 * Inert without OPENROUTER_MANAGEMENT_KEY: every call answers
 * `not-configured` and nothing paid can run.
 */
export const MANAGEMENT_KEY_VAR = "OPENROUTER_MANAGEMENT_KEY";
const KEYS_API = "https://openrouter.ai/api/v1/keys";
const KEY_API = "https://openrouter.ai/api/v1/key";
const TIMEOUT_MS = 10_000;

/** Every key of one person shares this prefix, so a renewal can retire the older ones. */
export function planKeyName(userId: string, grantId: string): string {
  return `loki-plan:${userId}:${grantId}`;
}
const prefixOf = (userId: string) => `loki-plan:${userId}:`;

export type PlanKeyOutcome =
  | { ok: true; key: string; hash: string; limitUsd: number }
  | { ok: false; reason: "not-configured" | "no-engine-time" | "vendor"; detail: string };

type Env = Record<string, string | undefined>;

function managementKey(env: Env): string | null {
  const k = env[MANAGEMENT_KEY_VAR]?.trim();
  return k ? k : null;
}

async function call(
  fetchImpl: typeof fetch,
  url: string,
  token: string,
  init: { method: string; body?: unknown },
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> | null }> {
  const res = await fetchImpl(url, {
    method: init.method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { ok: res.ok, status: res.status, json };
}

function vendorWords(json: Record<string, unknown> | null, status: number): string {
  const err = json?.error as { message?: unknown } | undefined;
  return typeof err?.message === "string" ? err.message : `OpenRouter answered ${status}.`;
}

/** Create the key for one paid pass. A plan with no engine time gets no key and no call. */
export async function createPlanKey(
  input: { userId: string; grantId: string; limitUsd: number; expiresAt: Date },
  fetchImpl: typeof fetch = fetch,
  env: Env = process.env,
): Promise<PlanKeyOutcome> {
  const token = managementKey(env);
  if (!token) {
    return { ok: false, reason: "not-configured", detail: `${MANAGEMENT_KEY_VAR} is not set.` };
  }
  if (!(input.limitUsd > 0)) {
    return { ok: false, reason: "no-engine-time", detail: "This plan includes no engine time." };
  }
  const r = await call(fetchImpl, KEYS_API, token, {
    method: "POST",
    body: {
      name: planKeyName(input.userId, input.grantId),
      limit: input.limitUsd,
      limit_reset: null,
      include_byok_in_limit: true,
      expires_at: input.expiresAt.toISOString(),
    },
  }).catch(() => null);
  if (!r) return { ok: false, reason: "vendor", detail: "OpenRouter could not be reached." };
  const data = r.json?.data as { hash?: unknown; limit?: unknown } | undefined;
  const key = r.json?.key;
  if (!r.ok || typeof key !== "string" || typeof data?.hash !== "string") {
    return { ok: false, reason: "vendor", detail: vendorWords(r.json, r.status) };
  }
  const limit = typeof data.limit === "number" ? data.limit : input.limitUsd;
  return { ok: true, key, hash: data.hash, limitUsd: limit };
}

/**
 * Switch off every plan key this person holds except `keepHash`: the older
 * key after a renewal, or all of them when a pass lapses (`keepHash` null).
 */
export async function retirePlanKeys(
  userId: string,
  keepHash: string | null,
  fetchImpl: typeof fetch = fetch,
  env: Env = process.env,
): Promise<{ retired: number } | { error: string }> {
  const token = managementKey(env);
  if (!token) return { retired: 0 };
  let retired = 0;
  for (let offset = 0; offset < 10_000; offset += 100) {
    const list = await call(fetchImpl, `${KEYS_API}?offset=${offset}`, token, { method: "GET" });
    if (!list.ok) return { error: vendorWords(list.json, list.status) };
    const rows = (Array.isArray(list.json?.data) ? list.json.data : []) as Array<{
      name?: unknown;
      hash?: unknown;
      disabled?: unknown;
    }>;
    for (const row of rows) {
      if (typeof row.name !== "string" || !row.name.startsWith(prefixOf(userId))) continue;
      if (typeof row.hash !== "string" || row.hash === keepHash || row.disabled === true) continue;
      const off = await call(fetchImpl, `${KEYS_API}/${row.hash}`, token, {
        method: "PATCH",
        body: { disabled: true },
      });
      if (!off.ok) return { error: vendorWords(off.json, off.status) };
      retired++;
    }
    if (rows.length < 100) break;
  }
  return { retired };
}

/** What is left on a plan key, as OpenRouter counts it: the meter cannot drift from the ceiling. */
export async function planKeyRemaining(
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ limitUsd: number; remainingUsd: number; expiresAt: string | null } | null> {
  const r = await call(fetchImpl, KEY_API, key, { method: "GET" }).catch(() => null);
  const d = r?.ok ? (r.json?.data as Record<string, unknown> | undefined) : undefined;
  if (typeof d?.limit !== "number" || typeof d.limit_remaining !== "number") return null;
  return {
    limitUsd: d.limit,
    remainingUsd: Math.max(0, d.limit_remaining),
    expiresAt: typeof d.expires_at === "string" ? d.expires_at : null,
  };
}
