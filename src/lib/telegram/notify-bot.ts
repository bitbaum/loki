/**
 * Loki's notification bot — the one bot every Loki account can connect to.
 *
 * WHY A SECOND BOT. The owner's existing bot (TELEGRAM_BOT_TOKEN) carries his
 * conversation with OpenClaw, and Telegram gives a bot exactly ONE consumer of
 * its incoming messages. Linking a person needs Loki to see the moment they
 * press Start, so the notification bot's incoming messages come to Loki
 * (POST /api/telegram/webhook) and its only job is: link, unlink, deliver.
 *
 * Setup is one step for the operator: create a bot with @BotFather and set
 * TELEGRAM_NOTIFY_BOT_TOKEN and TELEGRAM_NOTIFY_BOT_USERNAME on the app. The
 * webhook registers itself the first time someone taps "Connect Telegram".
 * Until then Settings says Telegram is not set up here, and the operator's
 * own chat keeps working through the old bot.
 */
import { createHmac } from "node:crypto";
import { APP_URL } from "@/config/brand";

const API = "https://api.telegram.org";

/**
 * The notification bot's token — never the chat bot's. If both variables hold
 * the same token, ensureWebhook would point the owner's chat bot at Loki, and
 * Telegram refuses long polling while a webhook is set: the OpenClaw gateway
 * would stop receiving the owner's messages, pictures included, with nothing
 * failing loudly. So the same token counts as "not configured" (env.ts warns).
 */
export function notifyBotToken(): string | null {
  const token = process.env.TELEGRAM_NOTIFY_BOT_TOKEN?.trim() || null;
  if (token && token === process.env.TELEGRAM_BOT_TOKEN?.trim()) return null;
  return token;
}

export function notifyBotUsername(): string | null {
  return process.env.TELEGRAM_NOTIFY_BOT_USERNAME?.trim().replace(/^@/, "") || null;
}

export function notifyBotConfigured(): boolean {
  return Boolean(notifyBotToken() && notifyBotUsername());
}

/**
 * Telegram echoes this in X-Telegram-Bot-Api-Secret-Token on every webhook
 * call, so the route can refuse anything Telegram did not send. Derived from
 * AUTH_SECRET: nothing new to configure, and it rotates with it.
 */
export function webhookSecret(): string {
  const base = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "";
  return createHmac("sha256", base).update("telegram-notify-webhook").digest("hex").slice(0, 48);
}

export function startLink(code: string): string | null {
  const bot = notifyBotUsername();
  return bot ? `https://t.me/${bot}?start=${code}` : null;
}

export async function callBot<T = unknown>(
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const token = notifyBotToken();
  if (!token) return { ok: false, description: "notify bot not configured" };
  try {
    const res = await fetch(`${API}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    return (await res.json().catch(() => ({ ok: false }))) as {
      ok: boolean;
      result?: T;
      description?: string;
    };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : String(err) };
  }
}

let webhookReady = false;

/**
 * Whether the webhook must be (re)registered. A matching URL is not enough:
 * the secret Telegram sends is derived from AUTH_SECRET, and after a rotation
 * every update is refused with 403 while the URL still matches — the bot
 * looks connected and nothing reaches Loki. Telegram reports that refusal as
 * last_error_message, so a 401/403 there means "send the current secret".
 */
export function webhookNeedsSet(
  info: { url?: string; last_error_message?: string } | undefined,
  url: string,
): "none" | "register" | "resecret" {
  if (info?.url !== url) return "register";
  if (/\b(401|403)\b|forbidden|unauthori[sz]ed/i.test(info.last_error_message ?? "")) {
    return "resecret";
  }
  return "none";
}

/** Point the bot at Loki once per process; cheap to call before every link. */
export async function ensureWebhook(): Promise<boolean> {
  if (webhookReady) return true;
  const url = `${APP_URL}/api/telegram/webhook`;
  const info = await callBot<{ url?: string; last_error_message?: string }>("getWebhookInfo", {});
  const need = info.ok ? webhookNeedsSet(info.result, url) : "register";
  if (need === "none") return (webhookReady = true);
  const set = await callBot("setWebhook", {
    url,
    secret_token: webhookSecret(),
    allowed_updates: ["message", "my_chat_member"],
    // A first registration drops whatever queued before Loki was listening; a
    // secret repair keeps it, so messages refused with 403 are delivered now.
    drop_pending_updates: need === "register",
  });
  webhookReady = set.ok;
  return set.ok;
}
