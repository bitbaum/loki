/**
 * The notification bot's chat as a door to the person's Cat on OrangeCat.
 *
 * The owner talks to his bots through ONE Telegram chat: this bot's, which he
 * already linked (telegram-links.ts). A message there that is not /start or
 * /stop — words, a photo, or both — is handed to OrangeCat, signed
 * (POST /api/integrations/loki/telegram-inbound), where it becomes his
 * message in his direct conversation with the Cat. The Cat answers there, and
 * OrangeCat sends the answer back (POST /api/orangecat/telegram-reply), which
 * Loki delivers to this same chat.
 *
 * NEVER SILENCE. Every message gets the Cat's answer or one line saying why
 * not: no OrangeCat account connected, a kind of message the Cat cannot take
 * (a sticker, a voice note), a picture too large, Telegram not handing the
 * picture over, OrangeCat refusing or not answering. `bridgeToCat` returns
 * that line; the webhook sends it.
 *
 * Pure apart from its injected seams, so scripts/test/telegram-cat-bridge.ts
 * pins every branch without a network or a database.
 */
import { APP_URL } from "@/config/brand";
import type { NotifyUpdate } from "@/lib/telegram/notify-update";
import { urlOnDomains } from "@/lib/project-domains";

export type BridgeMessage = NonNullable<NotifyUpdate["message"]>;

/** OrangeCat's path for a message from a linked Telegram chat. */
export const ORANGECAT_TELEGRAM_INBOUND_PATH = "/api/integrations/loki/telegram-inbound";

/**
 * Largest picture handed over. OrangeCat takes a photo as the Cat chat does
 * (`chatImageSchema`, src/services/cat/chat-images.ts): a data URL of at most
 * 2,800,000 characters. 2 MB of bytes is 2,666,668 characters of base64, which
 * leaves room for the `data:image/…;base64,` prefix.
 */
export const BRIDGE_IMAGE_MAX_BYTES = 2_000_000;

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export type ImageRef = { fileId: string; mediaType: ImageType };
export type PickedImage = ImageRef | "too-large" | "unsupported-type" | null;

/** The one picture to hand over: Telegram's largest size that fits, or an image file. */
export function pickInboundImage(msg: BridgeMessage): PickedImage {
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    // Telegram sends each photo in several sizes, smallest first. Take the
    // largest that fits; one with no size given is tried (getFile says).
    const sized = msg.photo
      .filter((p) => p.file_id)
      .sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0));
    const fits = sized.find((p) => (p.file_size ?? 0) <= BRIDGE_IMAGE_MAX_BYTES);
    if (!fits?.file_id) return sized.length > 0 ? "too-large" : null;
    return { fileId: fits.file_id, mediaType: "image/jpeg" };
  }
  const doc = msg.document;
  if (doc?.file_id && doc.mime_type?.startsWith("image/")) {
    const type = doc.mime_type.toLowerCase() as ImageType;
    if (!IMAGE_TYPES.includes(type)) return "unsupported-type";
    if ((doc.file_size ?? 0) > BRIDGE_IMAGE_MAX_BYTES) return "too-large";
    return { fileId: doc.file_id, mediaType: type };
  }
  return null;
}

/** Commands this bot keeps for itself: they are never a message to the Cat. */
export function isBotCommand(text: string | undefined): boolean {
  const t = (text ?? "").trim();
  return /^\/start(?:\s|$)/.test(t) || t === "/stop";
}

export type DownloadResult =
  | { ok: true; image: { mediaType: ImageType; base64: string } }
  | { ok: false; reason: "too-large" | "unavailable" };

/**
 * Fetch a picture's bytes through the bot: getFile names the path, the file
 * URL serves it. The token is in that URL, so it is built here and never
 * logged or returned.
 */
export async function downloadTelegramImage(
  ref: ImageRef,
  deps: {
    token: string | null;
    callBot: <T>(
      method: string,
      body: Record<string, unknown>,
    ) => Promise<{ ok: boolean; result?: T; description?: string }>;
    fetchImpl?: typeof fetch;
  },
): Promise<DownloadResult> {
  if (!deps.token) return { ok: false, reason: "unavailable" };
  const file = await deps.callBot<{ file_path?: string; file_size?: number }>("getFile", {
    file_id: ref.fileId,
  });
  const path = file.ok ? file.result?.file_path : undefined;
  if (!path) return { ok: false, reason: "unavailable" };
  if ((file.result?.file_size ?? 0) > BRIDGE_IMAGE_MAX_BYTES)
    return { ok: false, reason: "too-large" };
  try {
    const res = await (deps.fetchImpl ?? fetch)(
      `https://api.telegram.org/file/bot${deps.token}/${path}`,
      { signal: AbortSignal.timeout(20_000) },
    );
    if (!res.ok) return { ok: false, reason: "unavailable" };
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0) return { ok: false, reason: "unavailable" };
    if (bytes.length > BRIDGE_IMAGE_MAX_BYTES) return { ok: false, reason: "too-large" };
    return { ok: true, image: { mediaType: ref.mediaType, base64: bytes.toString("base64") } };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** The one line a person reads when their message did not reach the Cat. */
export const BRIDGE_REPLIES = {
  noActor:
    "Your Cat lives on OrangeCat, and this Loki account is not connected to it yet. Connect OrangeCat in Loki, then write here again.",
  unsupported:
    "Only words and photos reach your Cat from here, so this one was not sent. Write it, or send it as a photo.",
  tooLarge:
    "That picture is over 2 MB, so it was not sent to your Cat. Send it as a photo rather than a file.",
  pictureUnavailable:
    "Telegram did not hand over the picture, so nothing was sent to your Cat. Send it again.",
  timeout:
    "OrangeCat did not answer in time, so your Cat did not get this. Send it again in a moment.",
} as const;

export const CONNECT_ORANGECAT_BUTTON = {
  text: "Connect OrangeCat",
  url: `${APP_URL}/settings#account`,
};

/** Why OrangeCat refused, in a line: its own words where it gave some. */
export function refusalLine(
  status: number | null,
  body: string | undefined,
  error: string,
): string {
  if (status === null) {
    return /in time/.test(error)
      ? BRIDGE_REPLIES.timeout
      : `Your Cat did not get this: ${error}. Send it again in a moment.`;
  }
  if (status === 401) {
    return "Your Cat did not get this: OrangeCat refused Loki's signature (the shared secret differs between the two).";
  }
  let said = "";
  try {
    const json = JSON.parse(body ?? "") as { error?: { message?: string } | string };
    said = typeof json.error === "string" ? json.error : (json.error?.message ?? "");
  } catch {
    // not JSON: fall back to the status
  }
  if (status === 503 && !said)
    said = "the link between Loki and OrangeCat is not set up on OrangeCat";
  const reason = said.trim().replace(/[.\s]+$/, "") || `OrangeCat answered ${status}`;
  return `Your Cat did not get this: ${reason}.`;
}

export type BridgeOutcome =
  | { kind: "forwarded"; conversationId: string | null }
  | { kind: "failed"; reply: string; button?: { text: string; url: string } };

export interface BridgeDeps {
  /** "typing…" in the chat while Loki and OrangeCat work. Best-effort. */
  typing: () => Promise<unknown>;
  download: (ref: ImageRef) => Promise<DownloadResult>;
  post: (
    path: string,
    payload: Record<string, unknown>,
  ) => Promise<
    | { ok: true; status: number; body: string }
    | { ok: false; status: number | null; error: string; body?: string }
  >;
  now?: () => number;
}

/**
 * Hand one message from a linked chat to the person's Cat.
 * @param actorId the Loki user's `orangecat_actor_id`; null when OrangeCat is not connected.
 */
export async function bridgeToCat(
  input: { actorId: string | null; message: BridgeMessage },
  deps: BridgeDeps,
): Promise<BridgeOutcome> {
  if (!input.actorId) {
    return { kind: "failed", reply: BRIDGE_REPLIES.noActor, button: CONNECT_ORANGECAT_BUTTON };
  }
  const msg = input.message;
  const text = (msg.text ?? msg.caption ?? "").trim();
  const picked = pickInboundImage(msg);
  if (picked === "too-large") return { kind: "failed", reply: BRIDGE_REPLIES.tooLarge };
  if (picked === "unsupported-type" || (!picked && !text)) {
    return { kind: "failed", reply: BRIDGE_REPLIES.unsupported };
  }

  await deps.typing().catch(() => undefined);
  const images: Array<{ mediaType: string; base64: string }> = [];
  if (picked) {
    const got = await deps.download(picked);
    if (!got.ok) {
      return {
        kind: "failed",
        reply:
          got.reason === "too-large" ? BRIDGE_REPLIES.tooLarge : BRIDGE_REPLIES.pictureUnavailable,
      };
    }
    images.push(got.image);
  }

  const result = await deps.post(ORANGECAT_TELEGRAM_INBOUND_PATH, {
    actorId: input.actorId,
    text,
    images,
    telegramMessageId: msg.message_id ?? 0,
    issuedAt: new Date((deps.now ?? Date.now)()).toISOString(),
  });
  if (!result.ok) {
    return { kind: "failed", reply: refusalLine(result.status, result.body, result.error) };
  }
  // The Cat is thinking now; its answer arrives through /api/orangecat/telegram-reply.
  await deps.typing().catch(() => undefined);
  let conversationId: string | null = null;
  try {
    conversationId =
      (JSON.parse(result.body) as { data?: { conversationId?: string } }).data?.conversationId ??
      null;
  } catch {
    // a 2xx without the id is still delivered
  }
  return { kind: "forwarded", conversationId };
}

/** Telegram refuses a message over 4096 characters; the button says where the rest is. */
export const TELEGRAM_TEXT_MAX = 4000;

/**
 * The Cat's answer as it goes to the chat: the text (cut to what Telegram
 * takes, with an ellipsis), and ONE button back to the conversation — which is
 * also what lets it through sendToLinkedChat's "no button, no message" rule
 * without loosening it. Null when the link is not an https page on one of
 * OrangeCat's own hosts or on a registered project domain (fragheidi.ch,
 * src/lib/project-domains.ts): a signed body is trusted for what it says, but
 * a button only ever opens OrangeCat or one of our projects. http:, localhost
 * and IP literals are refused either way.
 */
export function shapeCatReply(
  input: { text: string; conversationUrl: string },
  orangecatHosts: readonly string[],
  registeredDomains: Iterable<string> = [],
): { text: string; buttons: Array<Array<{ text: string; url: string }>> } | null {
  let url: URL;
  try {
    url = new URL(input.conversationUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  const orangecat = orangecatHosts.some((h) => host === h || host.endsWith(`.${h}`));
  const project = !orangecat && urlOnDomains(input.conversationUrl, registeredDomains) !== null;
  if (!orangecat && !project) return null;
  const text = input.text.trim();
  const capped =
    text.length > TELEGRAM_TEXT_MAX ? `${text.slice(0, TELEGRAM_TEXT_MAX - 1)}…` : text;
  const label = orangecat ? "Open in OrangeCat" : `Open on ${host}`;
  return { text: capped, buttons: [[{ text: label, url: url.toString() }]] };
}

/**
 * Who a message from this chat goes to, if anyone: the linked person (their
 * Loki user and OrangeCat actor), or null — then the webhook answers as it
 * always did. The bot's own commands never go to the Cat and cost no lookup.
 */
export async function bridgeTarget<T>(
  message: BridgeMessage | undefined,
  lookup: () => Promise<T | null>,
): Promise<T | null> {
  if (!message || isBotCommand(message.text)) return null;
  return lookup();
}
