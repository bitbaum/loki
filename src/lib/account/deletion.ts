/**
 * Deleting an account takes 30 days (redesign PRD 6.12). The person is signed
 * out at once; signing in again inside the 30 days undoes it; after that the
 * daily retention cron deletes the account for good.
 *
 * The rules are pure so they can be tested without a database; the reads and
 * writes are in db/queries/account-deletion.ts.
 */
export const DELETION_GRACE_DAYS = 30;
const DAY_MS = 24 * 3_600_000;

/** The moment a scheduled account is deleted for good. */
export function purgeAt(scheduledAt: Date): Date {
  return new Date(scheduledAt.getTime() + DELETION_GRACE_DAYS * DAY_MS);
}

/** Scheduled accounts whose 30 days are over. */
export function isDue(scheduledAt: Date | null | undefined, now: Date): boolean {
  return Boolean(scheduledAt) && purgeAt(scheduledAt as Date).getTime() <= now.getTime();
}

/** "Your account will be deleted on 13 January 2027." */
export function deletionSentence(scheduledAt: Date, locale = "en-GB"): string {
  const day = purgeAt(scheduledAt).toLocaleDateString(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Zurich",
  });
  return `Your account will be deleted on ${day}. Sign in before then to keep it.`;
}
