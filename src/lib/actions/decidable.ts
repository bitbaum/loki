/**
 * Whether a waiting proposal can still be decided — the one rule the queue,
 * its count and the cron that retires dead drafts share.
 *
 * The cron (api/crons/check-pending-approvals → expireDeadDrafts) moves a
 * draft to `expired` once it is past its own `expiresAt` or older than
 * DRAFT_MAX_AGE_DAYS. It runs hourly, and when it is late or has not run, the
 * rows it would retire are still `draft`: /approvals counted them ("6 actions
 * waiting behind your PIN") and the queue listed them, though approving one
 * would act on a question that had already lapsed (owner's QA, 2026-12-05).
 * Reading through this rule makes the page true whether or not the cron ran.
 */

/**
 * How long an unanswered draft stays a live question. Past this it is retired:
 * a nudge nobody acted on in a month is not a decision still owed, and a queue
 * that never forgets stops being read at all.
 */
export const DRAFT_MAX_AGE_DAYS = 30;

const DAY_MS = 86_400_000;

export type DecidableFields = { createdAt: Date; expiresAt: Date | null };

export function isDraftDecidable(
  draft: DecidableFields,
  now: Date = new Date(),
  maxAgeDays: number = DRAFT_MAX_AGE_DAYS,
): boolean {
  if (draft.expiresAt && draft.expiresAt.getTime() <= now.getTime()) return false;
  return now.getTime() - draft.createdAt.getTime() <= maxAgeDays * DAY_MS;
}
