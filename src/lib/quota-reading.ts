/**
 * Quota left and reset, read from a tool's own output. Unknown is never plenty.
 */
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";

export type QuotaRead = {
  remaining: number | null;
  resetsAt: number | null;
  out: boolean;
  source: string;
  readAt: number;
};

const SHARE = /(\d{1,3})\s*%\s*(?:left|remaining|used)/i;
const RESET =
  /reset(?:s|ting)?\s+(?:on\s+)?([A-Za-z]{3}\s+\d{1,2}(?:\s+\d{1,2}:\d{2})?|\d{4}-\d{2}-\d{2}(?:[T ][0-9:.+-Z]+)?)/i;

export function quotaFromText(
  detail: string | null | undefined,
  source: string,
  now: number,
): QuotaRead {
  if (!detail?.trim()) {
    return { remaining: null, resetsAt: null, out: false, source, readAt: now };
  }
  const out = looksLikeAgentQuotaIssue(detail);
  const share = detail.match(SHARE);
  let remaining: number | null = null;
  if (share) {
    const n = Number(share[1]);
    if (Number.isFinite(n)) {
      remaining = /used/i.test(share[0]) ? Math.max(0, 1 - n / 100) : Math.min(1, n / 100);
    }
  }
  if (out && remaining === null) remaining = 0;
  const reset = detail.match(RESET)?.[1];
  const resetsAt = reset ? parseReset(reset, now) : null;
  return { remaining, resetsAt, out, source, readAt: now };
}

/**
 * A reset with no year is this year, or next year if that day has already
 * passed. `Date.parse("Dec 24")` is 2001-12-24, which is not a reset.
 */
export function parseReset(text: string, now: number): number | null {
  const iso = Date.parse(text);
  if (/^\d{4}-\d{2}-\d{2}/.test(text) && Number.isFinite(iso)) return iso;
  const named = text.match(/^([A-Za-z]{3})\s+(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!named) return Number.isFinite(iso) && new Date(iso).getUTCFullYear() > 2001 ? iso : null;
  const months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  const month = months.indexOf(named[1]!.toLowerCase());
  if (month < 0) return null;
  const day = Number(named[2]);
  const hour = named[3] ? Number(named[3]) : 0;
  const minute = named[4] ? Number(named[4]) : 0;
  const year = new Date(now).getUTCFullYear();
  let at = Date.UTC(year, month, day, hour, minute);
  if (at < now - 24 * 60 * 60_000) at = Date.UTC(year + 1, month, day, hour, minute);
  return at;
}
