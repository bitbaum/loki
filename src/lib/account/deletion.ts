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

/**
 * How long the record of a payment is kept after its account is gone, with no
 * name, address or account on it. Zero: the privacy page says that everything
 * is deleted, so the next daily pass deletes these too. Bookkeeping law may ask
 * for years; the owner settles that together with the page's own text, and this
 * is the one place to change it.
 */
export const PAYMENT_RECORDS_KEPT_YEARS: number = 0;

/** Records of payments older than this, whose account is gone, are deleted too. */
export function paymentRecordsCutoff(now: Date): Date {
  const cut = new Date(now);
  cut.setUTCFullYear(cut.getUTCFullYear() - PAYMENT_RECORDS_KEPT_YEARS);
  return cut;
}

/** What the person types to confirm: their handle, or their address without one. */
export function deletionConfirmWord(user: {
  username?: string | null;
  email?: string | null;
}): string {
  return user.username?.trim() || user.email?.trim() || "";
}

export const ACCOUNT_BACK = {
  title: "Your account is back",
  body: "You signed in again, so nothing is deleted. Your sites are online again. Connect Loki Desktop once more if you use it.",
} as const;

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
