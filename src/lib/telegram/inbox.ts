/**
 * Is the owner's Telegram chat bot actually collecting messages?
 *
 * Read-only: one getWebhookInfo call. It sends nothing to anyone, which is why
 * it lives here and not behind lib/notify/deliver.ts (the door for SENDING).
 * Pure decision, injectable fetch: pinned by scripts/test/telegram-inbound.ts.
 *
 * WHY A SECOND PROBE. probeGateway answers "is the process up?", and a process
 * can be up while its Telegram channel collects nothing. On 2026-11-23 a
 * screenshot sent to the chat bot reached no one — no agent turn, no booking,
 * no alert — and every check said all was well, because the gateway answered
 * HTTP. What a dead inbox looks like from outside is Telegram's own view of
 * the bot (getWebhookInfo), which works whatever state the gateway is in:
 *
 *   - a webhook URL is set. OpenClaw collects the chat bot's updates by long
 *     polling, and Telegram refuses getUpdates while a webhook is set, so the
 *     gateway receives nothing at all (and whoever owns the URL gets it);
 *   - updates are waiting on two checks in a row. A live long poll takes an
 *     update within a second of its arrival, so a non-zero count ten minutes
 *     apart means nothing is collecting them.
 *
 * Unknown is not healthy and not broken: no token, or Telegram unreachable,
 * changes no alert (the gateway probe and the box's own checks cover those).
 */

export type TelegramInbox =
  | { known: false; detail: string }
  | { known: true; webhookHost: string | null; pending: number; lastError: string | null };

/** Telegram's view of the bot's inbox. Never throws, never returns the token or a full URL. */
export async function probeTelegramInbox(
  token: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<TelegramInbox> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/getWebhookInfo`, {
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: { url?: string; pending_update_count?: number; last_error_message?: string };
    } | null;
    if (!body?.ok || !body.result) {
      return {
        known: false,
        detail: `getWebhookInfo: ${body?.description ?? `HTTP ${res.status}`}`.slice(0, 120),
      };
    }
    const url = body.result.url?.trim() ?? "";
    let webhookHost: string | null = null;
    if (url) {
      try {
        webhookHost = new URL(url).host;
      } catch {
        webhookHost = "an unparsable URL";
      }
    }
    return {
      known: true,
      webhookHost,
      pending: Math.max(0, Number(body.result.pending_update_count) || 0),
      lastError: body.result.last_error_message?.slice(0, 120) ?? null,
    };
  } catch (e) {
    const why =
      e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
    return { known: false, detail: `getWebhookInfo: ${why}`.slice(0, 120) };
  } finally {
    clearTimeout(timer);
  }
}

export type InboxVerdict = { stuck: boolean | null; detail: string };

/**
 * stuck=true: messages sent to the chat bot are not reaching the agent.
 * stuck=null: could not tell — leave any alert as it is.
 * prevPending is the count from the previous check (null on the first one).
 */
export function telegramInboxVerdict(
  inbox: TelegramInbox,
  prevPending: number | null,
): InboxVerdict {
  if (!inbox.known) return { stuck: null, detail: inbox.detail };
  if (inbox.webhookHost) {
    return {
      stuck: true,
      detail: `a webhook is set on the chat bot (${inbox.webhookHost}${inbox.lastError ? `, last error: ${inbox.lastError}` : ""}), so the gateway's polling receives nothing`,
    };
  }
  if (inbox.pending > 0 && (prevPending ?? 0) > 0) {
    return {
      stuck: true,
      detail: `${inbox.pending} message(s) have waited unread since the last check — nothing is collecting the chat bot's updates`,
    };
  }
  return { stuck: false, detail: `collecting (${inbox.pending} waiting)` };
}
