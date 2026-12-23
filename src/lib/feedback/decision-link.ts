/**
 * One-tap links for a visitor's or client's report: Approve and Decline.
 *
 * The same idea and the same rails as lib/actions/action-link.ts (the token IS
 * the authorisation, so it needs no login; one feedback id; 30 days; opening
 * it only asks, a press decides; a second press changes nothing), signed under their OWN namespace so
 * a token for one family can never pass for the other.
 *
 * Approve starts a build (implementFeedback) — reversible: the change opens as
 * a draft/preview, nothing is live until Publish. Decline files the report
 * away with a reason — reversible too (Reopen). Neither carries the owner pass.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { APP_URL } from "@/config/brand";

export const FEEDBACK_LINK_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const FEEDBACK_LINK_VERBS = ["approve", "decline"] as const;
export type FeedbackLinkVerb = (typeof FEEDBACK_LINK_VERBS)[number];
export type FeedbackLinkClaim = { feedbackId: string; userId: string; verb: FeedbackLinkVerb };

function secret(): string {
  const value = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is required for feedback decision links");
  return value;
}

function signature(payload: string): string {
  return createHmac("sha256", secret()).update(`feedback-decision:${payload}`).digest("base64url");
}

export function createFeedbackLinkToken(
  claim: FeedbackLinkClaim,
  now = Date.now(),
  ttlMs = FEEDBACK_LINK_TTL_MS,
): string {
  const payload = `${claim.feedbackId}.${claim.userId}.${claim.verb}.${now + ttlMs}`;
  return `${payload}.${signature(payload)}`;
}

/** Null for anything that is not a live, correctly signed claim. */
export function verifyFeedbackLinkToken(token: string, now = Date.now()): FeedbackLinkClaim | null {
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const [feedbackId, userId, verb, expiresRaw, supplied] = parts;
  if (!feedbackId || !userId || !verb || !supplied || !/^\d+$/.test(expiresRaw)) return null;
  if (!(FEEDBACK_LINK_VERBS as readonly string[]).includes(verb)) return null;
  if (Number(expiresRaw) < now) return null;
  const expected = signature(`${feedbackId}.${userId}.${verb}.${expiresRaw}`);
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { feedbackId, userId, verb: verb as FeedbackLinkVerb };
}

export function feedbackLinkUrl(claim: FeedbackLinkClaim, now = Date.now()): string {
  return `${APP_URL}/f/${createFeedbackLinkToken(claim, now)}`;
}

/** Edit opens the report with Loki's read prefilled; composition is not one-tap. */
export function feedbackEditUrl(projectName: string, feedbackId: string): string {
  return `${APP_URL}/inbox/reports?project=${encodeURIComponent(projectName)}&focus=${encodeURIComponent(feedbackId)}&edit=1`;
}

/** Why a report was declined: chips G can tap. The sender sees `senderKey`'s words (config/feedback-status.ts). */
export const DECLINE_REASONS = ["not-now", "out-of-scope", "needs-quote", "duplicate"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

export function isDeclineReason(v: unknown): v is DeclineReason {
  return typeof v === "string" && (DECLINE_REASONS as readonly string[]).includes(v);
}

/** archive_reason text for a declined report — a code, no DDL. */
export const DECLINED_PREFIX = "declined:";
export const declinedReason = (r: DeclineReason | null) => `${DECLINED_PREFIX}${r ?? "none"}`;
export function parseDeclined(archiveReason: string | null): {
  declined: boolean;
  reason: DeclineReason | null;
} {
  if (!archiveReason?.startsWith(DECLINED_PREFIX)) return { declined: false, reason: null };
  const code = archiveReason.slice(DECLINED_PREFIX.length);
  return { declined: true, reason: isDeclineReason(code) ? code : null };
}
