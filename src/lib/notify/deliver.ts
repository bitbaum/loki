/**
 * The one way any bot of the fleet reaches the owner: Loki's own jobs, the
 * box's alerting, OrangeCat's Cat. See lib/notify/policy.ts for the contract
 * and docs/telegram-notifications.md for who calls it.
 *
 * Every notice is RECORDED (an `alerts` row, so it is on /today or /system),
 * and only a notice the policy admits is SENT. A notice with no button never
 * reaches the phone: it is the list's, not the chat's.
 */
import { APP_URL } from "@/config/brand";
import {
  closeNotice,
  countDecisionDeliveries,
  countDeliveries,
  findOpenNotice,
  insertNotice,
  updateNotice,
  type NoticeMeta,
} from "@/db/queries/notices";
import { getUserById } from "@/db/queries/users";
import { logDebug } from "@/db/queries/debug-logs";
import { sendTelegramMessage, sendTelegramVoice } from "@/lib/actions/telegram-send";
import { telegramTargetFor } from "@/lib/actions/telegram-for-user";
import { getTelegramTarget } from "@/db/queries/telegram-links";
import { isCategoryOn } from "@/config/notify-categories";
import { notifyBotConfigured } from "@/lib/telegram/notify-bot";
import { sendToLinkedChat, sendVoiceToLinkedChat } from "@/lib/telegram/send-to-person";
import {
  categoryOf,
  decideDelivery,
  formatNotice,
  validateNotice,
  type NoticeRequest,
} from "@/lib/notify/policy";
import { voiceNoteFor, voicePitch } from "@/lib/notify/voice";

/** Recorded with a button → the operator's list. Without → /system's. */
export const NOTICE_TYPE = "notice";
export const SYSTEM_EVENT_TYPE = "system_event";

export type DeliverResult = {
  /** The list row this notice lives in. */
  alertId: string | null;
  /** True when a Telegram message went out. */
  sent: boolean;
  rang: boolean;
  /** Why it did not go to the phone, when it did not. */
  why?: string;
  /** A decision notice that is waiting (quiet night, safety cap) and will be retried. */
  held?: boolean;
};

/** The one line a burst of box sign-ins becomes. */
export function signinTitle(count: number): string {
  return count <= 1 ? "Someone signed in to bitbaum" : `${count} sign-ins to bitbaum`;
}

/**
 * Record a notice and, when the policy allows, send it. Never throws: a bot
 * that cannot reach the owner must not fail its own work over it.
 */
export async function deliverNotice(
  userId: string,
  input: NoticeRequest,
  now = Date.now(),
): Promise<DeliverResult> {
  try {
    return await deliver(userId, input, now);
  } catch (err) {
    void logDebug({
      source: "notify",
      level: "error",
      message: `notice from ${input.source} not recorded: ${err instanceof Error ? err.message : String(err)}`,
    });
    return { alertId: null, sent: false, rang: false, why: "error" };
  }
}

async function deliver(userId: string, input: NoticeRequest, now: number): Promise<DeliverResult> {
  const valid = validateNotice(input);
  const actionable = valid.ok;
  const type = actionable ? NOTICE_TYPE : SYSTEM_EVENT_TYPE;
  const notice = valid.ok ? valid.notice : input;
  const key = notice.key?.trim() || `${notice.source}:${notice.title}`;

  // One row per incident: a repeat raises the count on the open row instead of a new line.
  const open = await findOpenNotice(userId, type, key);
  const prev = (open?.metadata ?? {}) as NoticeMeta;
  const isDecision = notice.class === "decision";
  const meta: NoticeMeta = {
    ...prev,
    source: notice.source,
    key,
    urgency: notice.urgency,
    actions: notice.actions,
    seen: (prev.seen ?? 0) + 1,
    lastSeenAt: now,
    ...(notice.class ? { class: notice.class } : {}),
    // The marker the retry looks for. Only this code writes it, so a notice
    // recorded before it can never be re-sent after a deploy.
    ...(isDecision && !prev.deliveredAt ? { pending: true } : {}),
    ...(notice.feedbackId ? { feedbackId: notice.feedbackId } : {}),
  };
  const row = {
    title: notice.title.slice(0, 200),
    description: notice.body ?? null,
    severity: notice.urgency === "now" ? "urgent" : "info",
    actionUrl: notice.actions?.[0]?.url ?? null,
  };
  const hidden = notice.listed === false;
  const alertId = open
    ? (await updateNotice(open.id, { ...row, metadata: meta }), open.id)
    : ((
        await insertNotice({
          userId,
          type,
          ...row,
          metadata: meta,
          ...(hidden ? { dismissed: true, dismissedAt: new Date(now) } : {}),
        })
      )?.id ?? null);

  if (!valid.ok) {
    if (alertId) await updateNotice(alertId, { metadata: { ...meta, heldBecause: valid.reason } });
    return { alertId, sent: false, rang: false, why: valid.reason };
  }

  // WHERE, and whether at all: the person's own choices first.
  const target = await resolveTarget(userId, categoryOf(valid.notice));
  if ("why" in target) return { alertId, sent: false, rang: false, why: target.why };

  const hourAgo = new Date(now - 3600_000);
  const dayAgo = new Date(now - 24 * 3600_000);
  const decision = decideDelivery(
    valid.notice,
    {
      lastForKey: prev.deliveredAt ? { at: prev.deliveredAt, count: prev.delivered ?? 1 } : null,
      sourceLastHour: await countDeliveries(userId, hourAgo, notice.source),
      lastDay: await countDeliveries(userId, dayAgo),
      decisionsLastDay: isDecision ? await countDecisionDeliveries(userId, dayAgo) : 0,
    },
    now,
  );
  if (!decision.deliver) {
    if (alertId) {
      const burst = decision.reason === "burst" ? (prev.burst ?? 1) + 1 : undefined;
      await updateNotice(alertId, {
        ...(burst ? { title: signinTitle(burst) } : {}),
        metadata: {
          ...meta,
          heldBecause: decision.reason,
          // A held decision is retried, with the time it can go.
          ...(isDecision && decision.retryAfterMs ? { retryAt: now + decision.retryAfterMs } : {}),
          ...(burst ? { burst } : {}),
        },
      });
    }
    return {
      alertId,
      sent: false,
      rang: false,
      why: decision.reason,
      held: isDecision && decision.reason !== "held-reminder",
    };
  }

  const text = formatNotice(valid.notice);
  const buttons = [valid.notice.actions.map((a) => ({ text: a.label, url: a.url }))];
  let sent = false;
  if (valid.notice.voice) {
    const user = await getUserById(userId);
    const voice = await voiceNoteFor(text, user?.plan ?? "free");
    if (voice.audio) {
      const opts = { caption: text, buttons, silent: !decision.ring };
      const r =
        target.kind === "linked"
          ? await sendVoiceToLinkedChat(userId, voice.audio, opts)
          : await sendTelegramVoice(target.chat, voice.audio, opts);
      sent = r.ok;
    } else if (voice.pitch) {
      // Not entitled: the text still goes out, and once a month the owner of
      // the account is shown — like any customer — what voice notes cost.
      await deliverNotice(userId, voicePitch(APP_URL), now);
    }
  }
  if (!sent) {
    const r =
      target.kind === "linked"
        ? await sendToLinkedChat(userId, text, { buttons, silent: !decision.ring })
        : await sendTelegramMessage(target.chat, text, { buttons, silent: !decision.ring });
    sent = r.ok;
    if (!r.ok) {
      void logDebug({
        source: "notify",
        level: "warn",
        message: `telegram refused a notice: ${r.error}`,
      });
    }
  }
  if (sent && alertId) {
    await updateNotice(alertId, {
      metadata: {
        ...meta,
        delivered: (prev.delivered ?? 0) + 1,
        deliveredAt: now,
        heldBecause: undefined,
        retryAt: undefined,
        pending: false,
        burst: notice.class === "signin" ? 1 : undefined,
        reached: isDecision ? ["telegram"] : undefined,
      },
    });
  }
  return { alertId, sent, rang: sent && decision.ring };
}

type Target = { kind: "linked" } | { kind: "legacy"; chat: string } | { why: string };

/**
 * Where a person's notices go on Telegram:
 *  1. the kind is turned off in their Settings → nowhere;
 *  2. they connected Telegram (Settings → Notifications) → their own chat,
 *     through Loki's notification bot;
 *  3. the operator's chat from before per-person links (APP_TELEGRAM_CHAT_ID)
 *     → that chat, through the old bot, until he connects;
 *  4. otherwise nowhere — they hear through push and the list.
 */
async function resolveTarget(
  userId: string,
  category: ReturnType<typeof categoryOf>,
): Promise<Target> {
  const { chatId, choices } = await getTelegramTarget(userId);
  if (!isCategoryOn(choices, category)) return { why: `${category} is turned off in Settings` };
  if (chatId && notifyBotConfigured()) return { kind: "linked" };
  const legacy = await telegramTargetFor(userId);
  if (legacy) return { kind: "legacy", chat: legacy };
  return { why: "this person has not connected Telegram" };
}

/** The incident is over: close its row so the next occurrence is news again. Says nothing. */
export async function resolveNotice(userId: string, key: string): Promise<void> {
  await closeNotice(userId, NOTICE_TYPE, key).catch(() => 0);
  await closeNotice(userId, SYSTEM_EVENT_TYPE, key).catch(() => 0);
}
