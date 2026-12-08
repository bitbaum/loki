/**
 * Which reports are WAITING FOR A HUMAN DECISION — the one rule behind the
 * "needs you" count, the Home list and the sidebar number.
 *
 * Waiting = still `new`, filed by a person (a visitor, a client, a seat) —
 * not an AI review or the synthesizer, which are the fleet's own notes — and
 * fresh. A report older than STALE_DAYS is not counted: it is offered for
 * archive instead (never deleted), so a pile of old rows cannot bury the
 * client who wrote this morning (2026-12-04: 6 of 13 "to read" were over a
 * week old).
 *
 * And it is a report: it has words, and they are a person's. A row with no
 * text, the loop check's own filings, Loki's bot browser walking the site and
 * the owner trying their own widget all counted as "visitor reports to read"
 * (owner's QA, 2026-12-05). `isReportToRead` is that rule; the count and the
 * list both go through it (db/queries/site-feedback), so they cannot disagree.
 */
import { FEEDBACK_SOURCE } from "@/lib/constants/statuses";
import { hasProbeMarker } from "@/lib/loki/probe-conversations";

export const STALE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Sources whose notes wait for the owner. Null = a legacy row = a visitor. */
export const WAITING_SOURCES: readonly string[] = [
  FEEDBACK_SOURCE.VISITOR,
  FEEDBACK_SOURCE.CLIENT,
  FEEDBACK_SOURCE.MEMBER,
];

export function isWaitingSource(source: string | null | undefined): boolean {
  return !source || WAITING_SOURCES.includes(source);
}

export function isStale(createdAt: Date | string, now = Date.now()): boolean {
  return now - new Date(createdAt).getTime() > STALE_DAYS * DAY_MS;
}

/** Newest first, so the person who is waiting now is on top. */
export function freshFirst<T extends { createdAt: Date | string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

/** "just now", "14 min ago", "3 h ago", "5 d ago". */
export function ageWords(createdAt: Date | string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - new Date(createdAt).getTime()) / 60_000));
  if (min < 2) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} d ago`;
}

/**
 * Browsers that are not a person's: Loki's own bot browser (lib/bot-browser,
 * which signs itself "Loki bot browser"), a headless or scripted Chrome, and a
 * script posting without a browser at all.
 */
const INTERNAL_USER_AGENT =
  /Loki bot browser|HeadlessChrome|Playwright|Puppeteer|^node(?:-fetch)?\b|^undici\b|^curl\/|^python-requests\//i;

/** What the rule reads of a row. */
export type ReportToRead = {
  text: string | null | undefined;
  userAgent?: string | null;
  /** The account that filed it, when it was signed in. */
  reporterUserId?: string | null;
  /** The project's owner (site_feedback.user_id). */
  ownerUserId?: string | null;
};

/**
 * A note that says of itself that it is a test and should be ignored: "QA
 * TEST — please ignore", "QA test — ignore. No issue reported." Testers write
 * these by hand through the real widget, with a real browser, so neither the
 * probe marker nor the browser check sees them (owner's QA, 2026-12-06). Both
 * halves must be there: a visitor who writes "the test page is broken" or
 * "ignore my last note" is still a person with something to say.
 */
const SAYS_IT_IS_A_TEST =
  /\bqa[\s-]*test(?:ing)?\b|\btest(?:ing)?\s+(?:only|report|note|feedback|submission|message|entry)\b|\bthis\s+is\s+(?:just\s+|only\s+)?a\s+test\b|^\s*\[?test\]?\s*[-—–:.!]/i;
const ASKS_TO_BE_IGNORED =
  /\b(?:please\s+)?(?:ignore|disregard)\b|\bno\s+(?:real\s+)?issue\s+(?:reported|here)\b|\bnot\s+a\s+real\s+(?:report|issue|bug)\b/i;

export function isSelfDeclaredTest(text: string | null | undefined): boolean {
  if (!text) return false;
  return SAYS_IT_IS_A_TEST.test(text) && ASKS_TO_BE_IGNORED.test(text);
}

/** Filed by Loki's own checks, its bot browser, the owner trying the widget,
 *  or a tester who wrote that it is a test. */
export function isInternalReport(r: ReportToRead): boolean {
  if (hasProbeMarker(r.text)) return true;
  if (isSelfDeclaredTest(r.text)) return true;
  if (r.userAgent && INTERNAL_USER_AGENT.test(r.userAgent.trim())) return true;
  return Boolean(r.reporterUserId && r.ownerUserId && r.reporterUserId === r.ownerUserId);
}

/** A report with words in it, from someone outside: the only kind that waits. */
export function isReportToRead(r: ReportToRead): boolean {
  return Boolean(r.text?.trim()) && !isInternalReport(r);
}

/** Fresh and stale reports to read: the two numbers a project's summary shows. */
export function waitingCounts<T extends ReportToRead & { createdAt: Date | string }>(
  rows: T[],
  now = Date.now(),
): { fresh: number; stale: number } {
  let fresh = 0;
  let stale = 0;
  for (const r of rows) {
    if (!isReportToRead(r)) continue;
    if (isStale(r.createdAt, now)) stale += 1;
    else fresh += 1;
  }
  return { fresh, stale };
}

const sameWords = (a: string, b: string) =>
  a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * What a waiting report's row says: the visitor's own words first, and Loki's
 * reading of them underneath only when it says something else. The row showed
 * the reading IN PLACE of the words, so the owner approved a paraphrase
 * without seeing what was asked (owner's QA, 2026-12-05).
 */
export function reportWords(r: { text: string; meaning?: string | null }): {
  text: string;
  reading: string | null;
} {
  const text = r.text.trim();
  const reading = r.meaning?.trim() || null;
  return { text, reading: reading && !sameWords(reading, text) ? reading : null };
}
