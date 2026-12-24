/**
 * The free models a welcome build runs on, and whether they can take one now.
 *
 * - The models: the ones the chat chain is configured with
 *   (config/chat-models CHAT_CHAIN, LOKI_OPENROUTER_MODELS), those that are
 *   free at the vendor. No list is kept here.
 * - The key stays on Loki's server. The builder gets a pass to an address of
 *   Loki's that sends requests to those models only (free-gateway.ts), so
 *   nothing in it can pay for anything.
 *
 * Everything else fails closed: no key, no free model, too few free requests
 * left today, or a vendor that does not answer, and no welcome build starts.
 */
import { modelCostAt } from "@bitbaum/ai-kit";
import { CHAT_CHAIN, providerModels } from "@/config/chat-models";
import { appUrl } from "@/lib/email";
import { freeBuildPass } from "./free-gateway";

const vendor = CHAT_CHAIN.find((p) => p.id === "openrouter");
export const FREE_BUILD_VENDOR_URL = vendor?.baseUrl ?? "";
const CHECK_TIMEOUT_MS = 5_000;
/** An answer is reused this long; the box and the dispatch ask often. */
const CHECK_TTL_MS = 60_000;
/** Free requests are counted per day for all of Loki, the chat included. A
 *  build takes many; one that would stop half way does not start. */
export const REQUESTS_FOR_A_BUILD = 150;

export type FreeBuildEngine =
  | { state: "ready"; models: string[] }
  /** Not set up, or today's free requests are nearly gone. */
  | { state: "none"; why: string }
  /** The vendor did not answer, so nothing is known now. */
  | { state: "unknown" };

/** The configured models that cost nothing, in the configured order. */
export function freeBuildModels(): string[] {
  return vendor ? providerModels(vendor).filter((m) => modelCostAt(vendor, m) === "free") : [];
}

export function freeBuildKey(env: NodeJS.ProcessEnv = process.env): string | null {
  return (vendor && env[vendor.keyEnv]?.trim()) || null;
}

/** Free requests left today, as the vendor counts them; null when it does not say. */
export function freeRequestsLeft(body: unknown): number | null {
  const left = (body as { data?: { free_model_daily_requests?: { remaining?: unknown } } } | null)
    ?.data?.free_model_daily_requests?.remaining;
  return typeof left === "number" ? left : null;
}

let cached: { key: string; at: number; left: number | null } | null = null;

export async function readFreeBuildEngine(
  deps: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; now?: number } = {},
): Promise<FreeBuildEngine> {
  const key = freeBuildKey(deps.env);
  if (!key) return { state: "none", why: "no key for the free models is set" };
  const models = freeBuildModels();
  if (models.length === 0) return { state: "none", why: "no free model is configured" };

  const now = deps.now ?? Date.now();
  if (!cached || cached.key !== key || now - cached.at > CHECK_TTL_MS) {
    const res = await (deps.fetchImpl ?? fetch)(`${FREE_BUILD_VENDOR_URL}/key`, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    }).catch(() => null);
    if (!res || res.status >= 500 || res.status === 429) return { state: "unknown" };
    cached = {
      key,
      at: now,
      left: freeRequestsLeft(res.ok ? await res.json().catch(() => null) : null),
    };
  }
  if (cached.left === null) return { state: "none", why: "the key for the free models is refused" };
  return cached.left >= REQUESTS_FOR_A_BUILD
    ? { state: "ready", models }
    : { state: "none", why: `${cached.left} free requests are left today, too few for a build` };
}

/**
 * What Claude Code in the builder is given: Loki's address, the account's pass
 * to it, and a free model under every name it may ask for.
 */
export function freeBuildEnv(userId: string, models: string[]): Record<string, string> {
  const pass = freeBuildPass(userId);
  const model = models[0];
  if (!pass || !model) return {};
  return {
    // Claude Code adds /v1/messages itself.
    ANTHROPIC_BASE_URL: `${appUrl()}/api/free-build`,
    ANTHROPIC_AUTH_TOKEN: pass,
    ANTHROPIC_API_KEY: "",
    ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
  };
}
