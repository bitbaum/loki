/**
 * What the public feedback widget may send us, before anyone is pinged.
 * Honeypot and timing only — no captcha vendor, no cost.
 *
 *  - A hidden field a person never sees: filled = a bot.
 *  - A form posted faster than a person can read it (MIN_FILL_MS): a bot.
 *    Older widgets send no timing; they are not punished for it.
 *  - Empty or link-only text is not a request.
 *  - At most NOTICES_PER_HOUR announcements per address + site: the rows are
 *    still stored and listed on Home (persist first), but past that nobody is
 *    pinged — a flood is one thing to read, not forty notifications.
 *
 * A bot's row is stored archived with `spam:<why>` in archive_reason and never
 * announced, and the bot gets the same "ok" a person does (no signal to tune).
 */
export const MIN_FILL_MS = 1500;
export const NOTICES_PER_HOUR = 5;
export const SPAM_PREFIX = "spam:";

export type IngestVerdict =
  | { kind: "ok" }
  | { kind: "spam"; why: "honeypot" | "too-fast" }
  | { kind: "refuse"; why: "empty" | "links-only" };

const URL_RE = /(?:https?:\/\/|www\.)\S+/gi;

export function judgeIngest(input: {
  text: string;
  honeypot?: string | null;
  elapsedMs?: number | null;
}): IngestVerdict {
  const text = input.text.trim();
  if (!text) return { kind: "refuse", why: "empty" };
  // Only a link and nothing a person could mean by it.
  if (text.replace(URL_RE, "").replace(/[\s\p{P}\p{S}]/gu, "") === "")
    return { kind: "refuse", why: "links-only" };
  if (input.honeypot && input.honeypot.trim()) return { kind: "spam", why: "honeypot" };
  if (typeof input.elapsedMs === "number" && input.elapsedMs >= 0 && input.elapsedMs < MIN_FILL_MS)
    return { kind: "spam", why: "too-fast" };
  return { kind: "ok" };
}

export const spamReason = (why: string) => `${SPAM_PREFIX}${why}`;
