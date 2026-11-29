/**
 * What an update to Loki's notification bot asks for — decided without a
 * network or a database, so the webhook's branches are pinned by fixtures.
 *
 * WHY PICTURES ARE NAMED. This bot only links, unlinks and delivers; the chat
 * that reads pictures and books what is in them is the owner's chat bot
 * (OpenClaw, scripts/openclaw/loki-skill). A screenshot sent here used to get
 * the same one line as any text, which reads as "Loki saw it" when nothing
 * will act on it. A picture gets an answer that says it was not read and
 * where to send it, and the webhook records that one arrived.
 */

export type NotifyUpdate = {
  message?: {
    message_id?: number;
    text?: string;
    caption?: string;
    chat?: { id?: number; type?: string };
    from?: { username?: string };
    photo?: Array<{ file_id?: string; file_size?: number; width?: number; height?: number }>;
    document?: { file_id?: string; mime_type?: string; file_name?: string; file_size?: number };
  };
  my_chat_member?: {
    chat?: { id?: number };
    new_chat_member?: { status?: string };
  };
};

export type NotifyIntent =
  | { kind: "ignore" }
  | { kind: "left"; chatId: number }
  | { kind: "start"; chatId: number; code: string; username: string | null }
  | { kind: "stop"; chatId: number }
  | { kind: "picture"; chatId: number; source: "photo" | "image-document" }
  | { kind: "other"; chatId: number };

const START = /^\/start(?:\s+([A-Za-z0-9_-]{8,64}))?$/;

export function classifyNotifyUpdate(update: NotifyUpdate): NotifyIntent {
  const left = update.my_chat_member;
  if (left?.chat?.id && ["kicked", "left"].includes(left.new_chat_member?.status ?? "")) {
    return { kind: "left", chatId: left.chat.id };
  }
  const msg = update.message;
  const chatId = msg?.chat?.id;
  if (!msg || !chatId || msg.chat?.type !== "private") return { kind: "ignore" };

  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    return { kind: "picture", chatId, source: "photo" };
  }
  if (msg.document?.mime_type?.startsWith("image/")) {
    return { kind: "picture", chatId, source: "image-document" };
  }

  const text = (msg.text ?? "").trim();
  const start = START.exec(text);
  if (start?.[1]) {
    return { kind: "start", chatId, code: start[1], username: msg.from?.username ?? null };
  }
  if (text === "/stop") return { kind: "stop", chatId };
  return { kind: "other", chatId };
}

export const PICTURE_REPLY =
  "I can't read pictures in this chat: it only delivers Loki's notices, so nothing in this one was saved or booked. Send it to your Loki chat instead, or open Loki and add it there.";
