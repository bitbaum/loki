/**
 * The free models a welcome build runs on, and the one key it may use.
 *
 * The rule (owner, 23 Dec 2026): a person who does not pay costs CHF 0. So a
 * welcome build never touches a key that can spend. A builder is a machine
 * the person's agent controls: any key in it can be read out and used for a
 * paid model, whatever model Loki asked for. "We only ask for free models" is
 * therefore not enough; the key itself has to be unable to pay, and the
 * vendor is asked whether that is so before the key is handed out.
 *
 * - The models: the ones the chat chain is configured with
 *   (config/chat-models CHAT_CHAIN, LOKI_OPENROUTER_MODELS), those that are
 *   free at the vendor. No list is kept here.
 * - The key: OPENROUTER_FREE_BUILD_KEY, a key with a credit limit of 0. The
 *   chat's own OPENROUTER_API_KEY is never used: it may hold credit.
 *
 * Everything else fails closed: no key, a key with any limit above 0 or none
 * at all, no free model, or a vendor that does not answer, and no welcome
 * build starts.
 */
import { modelCostAt } from "@bitbaum/ai-kit";
import { claudeCodeGatewayEnv } from "@bitbaum/ai-kit/plan-keys";
import { CHAT_CHAIN, providerModels } from "@/config/chat-models";

export const FREE_BUILD_KEY_VAR = "OPENROUTER_FREE_BUILD_KEY";

const VENDOR_ID = "openrouter";
const CHECK_TIMEOUT_MS = 5_000;
/** An answer is reused this long; the box and the dispatch ask often. */
const CHECK_TTL_MS = 60_000;

export type FreeBuildEngine =
  | { state: "ready"; key: string; models: string[] }
  /** Not set up: no key, no free model, or a key that could spend money. */
  | { state: "none"; why: string }
  /** The vendor did not answer, so nothing is known about the key now. */
  | { state: "unknown" };

/** The configured models that cost nothing, in the configured order. */
export function freeBuildModels(): string[] {
  const vendor = CHAT_CHAIN.find((p) => p.id === VENDOR_ID);
  return vendor ? providerModels(vendor).filter((m) => modelCostAt(vendor, m) === "free") : [];
}

/** Can this key pay for anything? Only the vendor's own "limit 0" says no. */
export function keyCannotSpend(body: unknown): boolean {
  const data = (body as { data?: { limit?: unknown } } | null)?.data;
  return data?.limit === 0;
}

let cached: { key: string; at: number; spendless: boolean } | null = null;

export async function readFreeBuildEngine(
  deps: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; now?: number } = {},
): Promise<FreeBuildEngine> {
  const env = deps.env ?? process.env;
  const key = env[FREE_BUILD_KEY_VAR]?.trim();
  if (!key) return { state: "none", why: "no key for free builds is set" };
  const models = freeBuildModels();
  if (models.length === 0) return { state: "none", why: "no free model is configured" };

  const now = deps.now ?? Date.now();
  if (!cached || cached.key !== key || now - cached.at > CHECK_TTL_MS) {
    const vendor = CHAT_CHAIN.find((p) => p.id === VENDOR_ID)!;
    const res = await (deps.fetchImpl ?? fetch)(`${vendor.baseUrl}/key`, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    }).catch(() => null);
    if (!res || res.status >= 500 || res.status === 429) return { state: "unknown" };
    const body = res.ok ? await res.json().catch(() => null) : null;
    cached = { key, at: now, spendless: keyCannotSpend(body) };
  }
  return cached.spendless
    ? { state: "ready", key, models }
    : { state: "none", why: "the key for free builds is refused or could spend money" };
}

/**
 * What Claude Code in the builder is given: the gateway, the spendless key,
 * and a free model under every name it may ask for.
 */
export function freeBuildEnv(engine: { key: string; models: string[] }): Record<string, string> {
  const model = engine.models[0]!;
  return {
    ...claudeCodeGatewayEnv(engine.key),
    ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
  };
}
