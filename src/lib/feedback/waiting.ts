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
 */
import { FEEDBACK_SOURCE } from "@/lib/constants/statuses";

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
