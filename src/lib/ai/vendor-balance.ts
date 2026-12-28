/**
 * What a vendor says is left, asked of the vendor itself.
 *
 * The usage log says what the apps called; it cannot say what remains. The
 * owner asked for both (2026-11-15: "how much quota … how much you have left
 * for each provider"). OpenRouter publishes it for the key that asks:
 * GET /api/v1/key returns credits used today, this week and this month, the
 * credits left, whether the account ever bought credits, and how many
 * free-model requests are left today
 * (https://openrouter.ai/docs/api-reference/limits, read 2026-11-15).
 *
 * DeepSeek publishes it too: GET /user/balance (api-docs.deepseek.com/api/
 * get-user-balance, read 2026-12-28). Groq, OpenAI and Anthropic publish no
 * balance for a plain key; the card says so rather than drawing a number it
 * does not have.
 */

export interface OpenRouterKeyInfo {
  usage_daily?: number;
  usage_weekly?: number;
  usage_monthly?: number;
  limit_remaining?: number | null;
  is_free_tier?: boolean;
  free_model_daily_requests?: { used?: number; limit?: number } | null;
}

const usd = (v: number) => `$${v.toFixed(v > 0 && v < 0.01 ? 4 : 2)}`;
const n = (v: number) => v.toLocaleString("en-US");

/** The key's numbers, in sentences. Pure. */
export function openRouterBalanceLines(info: OpenRouterKeyInfo): string[] {
  const lines: string[] = [];
  const free = info.free_model_daily_requests;
  if (free && typeof free.limit === "number" && typeof free.used === "number") {
    const left = Math.max(0, free.limit - free.used);
    lines.push(
      `Free models: ${n(free.used)} of ${n(free.limit)} requests used today, ${n(left)} left.`,
    );
    // OpenRouter's rule (same docs page, read 2026-11-15): under $10 of credits
    // bought in all, 50 free-model requests a day; from $10, 1,000 a day.
    if (free.limit < 1000) {
      lines.push(
        "Buying $10 of OpenRouter credits once raises the free models to 1,000 requests a day.",
      );
    }
  }
  const spent = [
    typeof info.usage_daily === "number" ? `${usd(info.usage_daily)} today` : null,
    typeof info.usage_weekly === "number" ? `${usd(info.usage_weekly)} this week` : null,
    typeof info.usage_monthly === "number" ? `${usd(info.usage_monthly)} this month` : null,
  ].filter(Boolean);
  if (spent.length) lines.push(`Credits spent: ${spent.join(" · ")}.`);
  if (typeof info.limit_remaining === "number") {
    lines.push(`Credits left on this key: ${usd(info.limit_remaining)}.`);
  } else if (info.limit_remaining === null) {
    lines.push("This key has no spending limit of its own.");
  }
  if (info.is_free_tier === true) {
    lines.push("The account has never bought credits, so only free models answer it.");
  }
  return lines;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** DeepSeek's answer, a sentence per currency. Pure. */
export function deepSeekBalanceLines(body: unknown): string[] {
  const infos = (body as { balance_infos?: unknown } | null)?.balance_infos;
  if (!Array.isArray(infos)) return [];
  return infos.flatMap((i: { currency?: unknown; total_balance?: unknown }) =>
    typeof i?.currency === "string" && Number.isFinite(Number(i.total_balance))
      ? [`Left: ${Number(i.total_balance).toFixed(2)} ${i.currency}.`]
      : [],
  );
}

const ASK: Record<string, { url: string; lines: (body: unknown) => string[] }> = {
  openrouter: {
    url: "https://openrouter.ai/api/v1/key",
    lines: (b) => {
      const { data } = (b ?? {}) as { data?: OpenRouterKeyInfo };
      return data ? openRouterBalanceLines(data) : [];
    },
  },
  deepseek: { url: "https://api.deepseek.com/user/balance", lines: deepSeekBalanceLines },
};

/**
 * What one company says about one key. Undefined: it tells no program. Null:
 * it was asked and did not answer. The key goes to that company and nowhere else.
 */
export async function balanceOf(
  vendor: string,
  key: string,
  fetchImpl: Fetch = fetch,
): Promise<string[] | null | undefined> {
  const ask = ASK[vendor];
  if (!ask || !key.trim()) return undefined;
  try {
    const res = await fetchImpl(ask.url, {
      headers: { Authorization: `Bearer ${key.trim()}` },
      signal: AbortSignal.timeout(5000),
    });
    const lines = res.ok ? ask.lines(await res.json()) : [];
    return lines.length ? lines : null;
  } catch {
    return null;
  }
}

let cached: { at: number; key: string; lines: string[] | null } | null = null;
const FRESH_MS = 5 * 60_000;

/**
 * OpenRouter's own figures for the server's key, at most every five minutes.
 * Null when there is no key or OpenRouter did not answer: "could not ask" is
 * never drawn as a balance.
 */
export async function openRouterBalance(
  key: string | undefined,
  now = Date.now(),
  fetchImpl: Fetch = fetch,
): Promise<string[] | null> {
  const k = key?.trim();
  if (!k) return null;
  if (cached && cached.key === k && now - cached.at < FRESH_MS) return cached.lines;
  let lines: string[] | null = null;
  try {
    const res = await fetchImpl("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${k}` },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const body = (await res.json()) as { data?: OpenRouterKeyInfo };
      lines = body.data ? openRouterBalanceLines(body.data) : null;
    }
  } catch {
    lines = null;
  }
  cached = { at: now, key: k, lines };
  return lines;
}
