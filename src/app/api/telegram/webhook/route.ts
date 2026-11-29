/**
 * POST /api/telegram/webhook — Loki's notification bot (lib/telegram/notify-bot.ts).
 *
 * Telegram calls this for the bot's messages. It does three things only:
 *  - "/start <code>" from the "Connect Telegram" link: link this chat to the
 *    person who asked for the code, and say so with a button to their choices;
 *  - "/stop", or the person blocking the bot: forget the chat;
 *  - anything else, from a LINKED chat: handed to the person's Cat on
 *    OrangeCat (lib/telegram/cat-bridge.ts). Telegram is answered at once and
 *    the hand-over runs after the response; the Cat's answer comes back
 *    through /api/orangecat/telegram-reply, and a message that cannot reach
 *    the Cat gets one line saying why — never silence;
 *  - anything else, from a chat nobody linked: one line saying where Loki
 *    lives. A picture gets a line saying it was NOT read, and the arrival is
 *    recorded.
 * Refuses any call without Telegram's secret-token header, and records the
 * refusal (a rotated AUTH_SECRET once made every update a silent 403).
 * Always answers 200 to Telegram for an authentic call, so a bad update is
 * not retried forever.
 */
import { after, NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { APP_URL } from "@/config/brand";
import { getLinkedChatOwner, linkChatByCode, unlinkChat } from "@/db/queries/telegram-links";
import { logDebug } from "@/db/queries/debug-logs";
import { postSignedToOrangeCat } from "@/lib/integrations/orangecat-signed-post";
import {
  bridgeTarget,
  bridgeToCat,
  downloadTelegramImage,
  type BridgeMessage,
} from "@/lib/telegram/cat-bridge";
import { callBot, notifyBotToken, webhookSecret } from "@/lib/telegram/notify-bot";
import {
  classifyNotifyUpdate,
  PICTURE_REPLY,
  type NotifyUpdate,
} from "@/lib/telegram/notify-update";

const SETTINGS_URL = `${APP_URL}/settings#notifications`;

// One "refused" line per ten minutes is enough to see the pattern; Telegram
// retries a refused update for hours, and each retry would be another row.
const REFUSAL_LOG_EVERY_MS = 10 * 60 * 1000;
let lastRefusalLoggedAt = 0;

function authentic(req: NextRequest): boolean {
  const got = Buffer.from(req.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const want = Buffer.from(webhookSecret());
  return got.length === want.length && timingSafeEqual(got, want);
}

async function reply(chatId: number, text: string, button?: { text: string; url: string }) {
  const sent = await callBot("sendMessage", {
    chat_id: chatId,
    text,
    ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}),
    link_preview_options: { is_disabled: true },
  });
  if (!sent.ok) throw new Error(`sendMessage failed: ${sent.description ?? "no reason given"}`);
}

/** After the response: hand one message to the person's Cat, or say why it did not go. */
async function forwardToCat(chatId: number, actorId: string | null, message: BridgeMessage) {
  try {
    const outcome = await bridgeToCat(
      { actorId, message },
      {
        typing: () => callBot("sendChatAction", { chat_id: chatId, action: "typing" }),
        download: (ref) => downloadTelegramImage(ref, { token: notifyBotToken(), callBot }),
        post: (path, payload) => postSignedToOrangeCat(path, payload),
      },
    );
    if (outcome.kind === "failed") {
      await reply(chatId, outcome.reply, outcome.button);
      void logDebug({
        source: "telegram/webhook",
        level: "warn",
        message: `a message to the Cat did not go: ${outcome.reply}`,
      });
    }
  } catch (err) {
    void logDebug({
      source: "telegram/webhook",
      level: "error",
      message: `a message to the Cat failed: ${err instanceof Error ? err.message : String(err)}`,
    });
    await reply(
      chatId,
      "Something went wrong on Loki, so your Cat did not get this. Send it again.",
    ).catch(() => undefined);
  }
}

export async function POST(req: NextRequest) {
  if (!authentic(req)) {
    const now = Date.now();
    if (now - lastRefusalLoggedAt > REFUSAL_LOG_EVERY_MS) {
      lastRefusalLoggedAt = now;
      void logDebug({
        source: "telegram/webhook",
        level: "warn",
        message:
          "refused an update with a missing or wrong secret token — if this repeats, the webhook was registered with an old AUTH_SECRET; Connect Telegram re-registers it",
      });
    }
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const update = (await req.json().catch(() => ({}))) as NotifyUpdate;
  const intent = classifyNotifyUpdate(update);
  try {
    switch (intent.kind) {
      case "ignore":
        break;
      case "left":
        await unlinkChat(String(intent.chatId));
        break;
      case "start": {
        const userId = await linkChatByCode(intent.code, String(intent.chatId), intent.username);
        if (userId) {
          await reply(
            intent.chatId,
            "Connected. Loki will send you here only what needs one tap from you — and nothing at night.",
            { text: "Choose what you get", url: SETTINGS_URL },
          );
        } else {
          await reply(
            intent.chatId,
            "That link has expired. Open Loki and tap Connect Telegram again.",
            { text: "Open Settings", url: SETTINGS_URL },
          );
        }
        break;
      }
      case "stop":
        await unlinkChat(String(intent.chatId));
        await reply(intent.chatId, "Disconnected. Loki will not message you here.");
        break;
      case "picture":
      case "other": {
        // A linked chat talks to the person's Cat. Telegram gets its 200 now;
        // the hand-over (a picture download, OrangeCat) runs after it.
        const message = update.message;
        const owner = await bridgeTarget(message, () => getLinkedChatOwner(String(intent.chatId)));
        if (message && owner) {
          after(() => forwardToCat(intent.chatId, owner.orangecatActorId, message));
          break;
        }
        if (intent.kind === "other") {
          await reply(
            intent.chatId,
            "This chat only delivers Loki's notices. To connect, open Loki → Settings → Notifications.",
            { text: "Open Settings", url: SETTINGS_URL },
          );
          break;
        }
        // Recorded before replying, so the arrival is on file even if the reply fails.
        await logDebug({
          source: "telegram/webhook",
          level: "warn",
          message: `a picture (${intent.source}) arrived at the notification bot and was not read; the sender was told to use their Loki chat`,
        });
        await reply(intent.chatId, PICTURE_REPLY, { text: "Open Loki", url: APP_URL });
        break;
      }
    }
  } catch (err) {
    void logDebug({
      source: "telegram/webhook",
      level: "error",
      message: `update (${intent.kind}) not handled: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
  return NextResponse.json({ ok: true });
}
