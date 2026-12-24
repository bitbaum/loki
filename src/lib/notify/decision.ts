/**
 * Decision notices: a person is waiting for the owner's yes.
 *
 * 2026-12-04: a client's request was the 13th Telegram message of the day,
 * was held by the daily cap that ten "someone signed in" notices had used,
 * and nothing else told the owner — no push device, no mail, one debug line.
 * This is the rule that makes that impossible:
 *
 *  1. Telegram through the gateway as class "decision" (outside the 12/day,
 *     its own safety cap; a quiet night queues it until 07:00).
 *  2. Push to every subscribed device.
 *  3. If neither reached the owner: mail, through the existing sender.
 *  4. If nothing reached: a row on Home — "N reports reached no channel".
 *
 * A held notice is retried by `retryHeldDecisions` (cron). The retry only
 * ever sees notices that carry the `pending` marker written by this code, so
 * a notice recorded before the deploy is never re-sent.
 */
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { siteFeedback } from "@/db/schema";
import { logDebug } from "@/db/queries/debug-logs";
import {
  dismissActiveAlertsByType,
  getActiveAlerts,
  getUserIdsWithActiveAlertType,
  refreshOrInsertActiveAlert,
} from "@/db/queries/alerts";
import { mergeNoticeMeta, findPendingDecisionNotices, type NoticeMeta } from "@/db/queries/notices";
import { getUserById } from "@/db/queries/users";
import { decisionMailTemplate } from "@/lib/email";
import { sendListMail } from "@/lib/mail/list-mail";
import { pushToUser } from "@/lib/push-fanout";
import { deliverNotice } from "@/lib/notify/deliver";
import type { NoticeRequest } from "@/lib/notify/policy";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";

export const NO_CHANNEL_ALERT = "feedback_no_channel";

export type DecisionNotice = Omit<NoticeRequest, "class" | "urgency"> & {
  feedbackId: string;
  /** Web push for the same notice (url opens the report). */
  push: { title: string; body: string; url: string; tag: string };
  /** Mail subject, when the mail fallback is needed. */
  emailSubject: string;
  urgency?: NoticeRequest["urgency"];
};

export type DecisionResult = {
  reached: ("telegram" | "push" | "email")[];
  /** Waiting for a quiet night or a cap to pass; the cron retries it. */
  held: boolean;
  noChannel: boolean;
};

export async function deliverDecision(
  userId: string,
  n: DecisionNotice,
  now = Date.now(),
): Promise<DecisionResult> {
  const { push, emailSubject, ...req } = n;
  const r = await deliverNotice(
    userId,
    { ...req, urgency: n.urgency ?? "today", class: "decision" },
    now,
  );
  const reached: DecisionResult["reached"] = [];
  if (r.sent) reached.push("telegram");
  if (r.held) return { reached, held: true, noChannel: false };
  // The same incident already went out: a repeat is not a new announcement.
  if (r.why === "held-reminder") return { reached, held: false, noChannel: false };

  const pushed: { sent: number; reason?: string } = await pushToUser(userId, push).catch(() => ({
    sent: 0,
  }));
  if (pushed.sent > 0) reached.push("push");

  // Mail only when neither of the quick channels got through.
  if (reached.length === 0) {
    const user = await getUserById(userId).catch(() => null);
    if (user?.email) {
      const sent = await sendListMail({
        userId,
        to: user.email,
        list: "decisions",
        build: (unsubscribeUrl) =>
          decisionMailTemplate({
            subject: emailSubject,
            lines: [n.title, ...(n.body ? [n.body] : [])],
            buttons: n.actions.map((a) => ({ label: a.label, url: a.url })),
            unsubscribeUrl,
          }),
      }).catch(() => false);
      if (sent) reached.push("email");
    }
  }

  const noChannel = reached.length === 0;
  if (r.alertId) {
    await mergeNoticeMeta(r.alertId, {
      pending: false,
      reached,
      ...(noChannel ? { heldBecause: "no-channel" } : {}),
    }).catch(() => undefined);
  }
  if (noChannel) {
    await raiseNoChannel(userId, n.feedbackId).catch(() => undefined);
    void logDebug({
      source: "notify/decision",
      level: "warn",
      message: `decision notice for ${n.feedbackId} reached no channel (telegram: ${r.why ?? "not sent"}, push: ${pushed.reason ?? "none"}, email: no address)`,
    });
  } else if (reached.length === 1 && reached[0] === "email") {
    void logDebug({
      source: "notify/decision",
      level: "warn",
      message: `decision notice for ${n.feedbackId} went by email: telegram ${r.why ?? "not sent"}, no push device`,
    });
  }
  return { reached, held: false, noChannel };
}

/** The Home line: "N reports reached no channel". One row per user, its list kept in metadata. */
export function noChannelTitle(count: number): string {
  return count === 1 ? "1 report reached no channel" : `${count} reports reached no channel`;
}

async function raiseNoChannel(userId: string, feedbackId: string): Promise<void> {
  const open = (await getActiveAlerts(userId)).find((a) => a.type === NO_CHANNEL_ALERT);
  const prev = ((open?.metadata ?? {}) as { feedbackIds?: string[] }).feedbackIds ?? [];
  const ids = Array.from(new Set([...prev, feedbackId])).slice(-50);
  await refreshOrInsertActiveAlert(
    {
      userId,
      type: "feedback_no_channel",
      severity: "warning",
      title: noChannelTitle(ids.length),
      description:
        "Push, Telegram and email did not reach you. They are in the Inbox; turn on a channel in Settings.",
      actionUrl: "/inbox/reports",
      metadata: { feedbackIds: ids },
    },
    {
      renew: (p) =>
        ((p as { feedbackIds?: string[] } | null)?.feedbackIds?.length ?? 0) < ids.length,
    },
  );
}

/** Reports that are no longer waiting are no longer "without a channel". */
export async function syncNoChannelAlert(userId: string): Promise<void> {
  const open = (await getActiveAlerts(userId)).find((a) => a.type === NO_CHANNEL_ALERT);
  if (!open) return;
  const ids = ((open.metadata ?? {}) as { feedbackIds?: string[] }).feedbackIds ?? [];
  const rows = ids.length
    ? await db
        .select({ id: siteFeedback.id, status: siteFeedback.status })
        .from(siteFeedback)
        .where(inArray(siteFeedback.id, ids))
    : [];
  const waiting = rows.filter((r) => r.status === FEEDBACK_STATUS.NEW).map((r) => r.id);
  if (waiting.length === 0) {
    await dismissActiveAlertsByType(userId, NO_CHANNEL_ALERT);
    return;
  }
  if (waiting.length !== ids.length) {
    await refreshOrInsertActiveAlert({
      userId,
      type: "feedback_no_channel",
      severity: "warning",
      title: noChannelTitle(waiting.length),
      description: open.description,
      actionUrl: "/",
      metadata: { feedbackIds: waiting },
    });
  }
}

/**
 * Cron: send held decision notices whose time has come. Reads only rows that
 * carry the `pending` marker (written at insert by this code), so nothing
 * recorded before the deploy is ever re-sent — Francesco's 4 Dec report
 * included. A report somebody already acted on is dropped, not announced.
 */
export async function retryHeldDecisions(
  now = Date.now(),
  rebuild: (feedbackId: string) => Promise<DecisionNotice | null>,
  userIdOf: (alertUserId: string) => string = (u) => u,
): Promise<{ looked: number; retried: number; dropped: number }> {
  const rows = await findPendingDecisionNotices();
  let retried = 0;
  let dropped = 0;
  for (const row of rows) {
    const meta = (row.metadata ?? {}) as NoticeMeta;
    if (!meta.feedbackId || (meta.retryAt && meta.retryAt > now)) continue;
    const notice = await rebuild(meta.feedbackId);
    if (!notice) {
      await mergeNoticeMeta(row.id, { pending: false, heldBecause: "no-longer-waiting" });
      dropped += 1;
      continue;
    }
    await mergeNoticeMeta(row.id, { retriedAt: now });
    await deliverDecision(userIdOf(row.userId), notice, now);
    retried += 1;
  }
  return { looked: rows.length, retried, dropped };
}

/** Cron: clear the "reached no channel" row of every owner whose reports were handled. */
export async function syncAllNoChannelAlerts(): Promise<void> {
  for (const userId of await getUserIdsWithActiveAlertType(NO_CHANNEL_ALERT)) {
    await syncNoChannelAlert(userId).catch(() => undefined);
  }
}
