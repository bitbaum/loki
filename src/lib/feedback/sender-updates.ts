/**
 * Tell the person who sent a report where it stands — by mail, when they left
 * an address, in their own language. The page (claim-feedback, /my-feedback)
 * says the same thing from the same table (config/feedback-status.ts); this is
 * only the mail half.
 *
 * Fire-and-forget: a mail problem never fails the approval it follows. Never
 * carries anything internal (config/feedback-status.ts holds the only words),
 * and an address is used for status mail only and deleted with the row.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { entities, siteFeedback } from "@/db/schema";
import type { SiteFeedback } from "@/db/schema";
import { appUrl, feedbackStatusTemplate, sendEmailFire } from "@/lib/email";
import { checkRateLimit } from "@/lib/rate-limit";
import { projectTitle } from "@/lib/project-display";
import { feedbackClaimPath, createFeedbackClaimToken } from "@/lib/feedback/claim-token";
import {
  detectLang,
  MAIL_STRINGS,
  MAILED_STAGES,
  stageWords,
  type FeedbackStage,
} from "@/config/feedback-status";
import { parseDeclined } from "@/lib/feedback/decision-link";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Status mails per address per day: a whole journey (approved, ready, live) plus a retry. */
const STATUS_MAILS_PER_ADDRESS_PER_DAY = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

export function senderEmail(row: Pick<SiteFeedback, "contact">): string | null {
  const to = row.contact?.trim().toLowerCase();
  return to && EMAIL_RE.test(to) ? to : null;
}

export async function tellSender(feedbackId: string, stage: FeedbackStage): Promise<boolean> {
  try {
    if (!MAILED_STAGES.includes(stage)) return false;
    const [row] = await db
      .select()
      .from(siteFeedback)
      .where(eq(siteFeedback.id, feedbackId))
      .limit(1);
    if (!row) return false;
    if (row.source && row.source !== "visitor" && row.source !== "client") return false;
    const to = senderEmail(row);
    if (!to) return false;
    // Once per report and stage (the resolve path and the ship notice both say "live").
    if (!checkRateLimit(`feedback:stage-mail:${row.id}:${stage}`, 1, 7 * DAY_MS)) return false;
    if (!checkRateLimit(`feedback:status-mail:${to}`, STATUS_MAILS_PER_ADDRESS_PER_DAY, DAY_MS))
      return false;
    const [project] = await db
      .select({ name: entities.name, title: entities.title, description: entities.description })
      .from(entities)
      .where(eq(entities.id, row.projectId))
      .limit(1);
    const site = project ? projectTitle(project) : "";
    const lang = detectLang(row.suggestion);
    const words = stageWords(stage, lang, parseDeclined(row.archiveReason).reason);
    const strings = MAIL_STRINGS[lang];
    const flat = row.suggestion.replace(/\s+/g, " ").trim();
    const token = createFeedbackClaimToken(row.id);
    const mail = feedbackStatusTemplate({
      subject: site ? `${site}: ${strings.subject[stage]}` : strings.subject[stage],
      heading: words.title,
      body: words.body,
      reason: words.reason,
      reasonLabel: strings.reason,
      excerpt: flat.length > 140 ? `${flat.slice(0, 140)}…` : flat,
      openLabel: strings.open,
      openUrl: `${appUrl()}${feedbackClaimPath(row.id)}`,
      deleteLabel: strings.delete,
      deleteUrl: `${appUrl()}/claim-feedback?token=${encodeURIComponent(token)}&delete=1`,
    });
    sendEmailFire(to, mail.subject, mail.html, mail.text);
    return true;
  } catch (err) {
    console.error("[feedback-sender-updates]", err instanceof Error ? err.message : err);
    return false;
  }
}
