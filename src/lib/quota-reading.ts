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
/** "resets Dec 24, 6am (UTC)", "resets 3:30pm (Europe/Zurich)", "reset at 9am". */
const RESET_CLOCK =
  /(?:reset(?:s|ting)?|try again|available again|until)\s+(?:on\s+|at\s+)?(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2})(?:,|\s+at)?\s+)?(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+)?(\d{1,2})(?::(\d{2}))?(?:\s*(am|pm))?\b(?:\s*\(([A-Za-z_]+(?:\/[A-Za-z_]+)*)\))?/i;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** Minutes a zone is ahead of UTC at a moment; 0 for a zone nobody knows. */
function zoneAhead(zone: string | undefined, at: number): number {
  if (!zone || /^(utc|gmt)$/i.test(zone)) return 0;
  try {
    const p = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    }).formatToParts(new Date(at));
    const n = (type: string) => Number(p.find((x) => x.type === type)?.value);
    const local = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
    return Math.round((local - at) / 60_000);
  } catch {
    return 0;
  }
}

/** When a limit starts again, in the words a CLI writes it. `now` is when it
 *  was said: a clock time alone is the next one after it. */
export function resetClockIn(text: string, now: number): number | null {
  const m = text.match(RESET_CLOCK);
  if (!m) return null;
  const hourRead = Number(m[4]);
  const minute = Number(m[5] ?? 0);
  const meridian = m[6]?.toLowerCase();
  if (minute > 59 || (meridian ? hourRead < 1 || hourRead > 12 : !m[5] || hourRead > 23))
    return null;
  const hour = meridian ? (hourRead % 12) + (meridian === "pm" ? 12 : 0) : hourRead;
  const zone = m[7];
  const day = new Date(now + zoneAhead(zone, now) * 60_000);
  const month = m[1] ? MONTHS.indexOf(m[1].toLowerCase()) : day.getUTCMonth();
  if (month < 0) return null;
  const at = (year: number, date: number) => {
    const local = Date.UTC(year, month, date, hour, minute);
    return local - zoneAhead(zone, local) * 60_000;
  };
  const year = day.getUTCFullYear();
  if (m[2]) {
    const named = at(year, Number(m[2]));
    return named < now - 180 * 24 * 60 * 60_000 ? at(year + 1, Number(m[2])) : named;
  }
  if (m[3]) {
    const weekday = "sun mon tue wed thu fri sat".split(" ").indexOf(m[3].toLowerCase());
    const date = day.getUTCDate() + ((weekday - day.getUTCDay() + 7) % 7);
    const named = at(year, date);
    return named > now ? named : at(year, date + 7);
  }
  const today = at(year, day.getUTCDate());
  return today > now ? today : at(year, day.getUTCDate() + 1);
}

/**
 * What a tool itself writes when a limit is reached, at the start of a line.
 * A tool that only talks about limits, or a rate limit it waits out, is not
 * out (R101).
 */
const TOOL_SAYS_OUT =
  /^[^A-Za-z0-9]*(?:(?:API )?Error:\s*)?(?:you(?:'|’)?(?:ve| have) (?:hit|reached|exhausted|used up) your\b.{0,60}(?:limit|quota|capacity|usage)|(?:claude |codex |\w+ )?(?:usage|weekly|daily|session|5-?hour)(?: usage)? limit reached|(?:resource_exhausted|quota exceeded|(?:402 Payment Required:\s*)?Grok Build usage balance exhausted|you have exhausted your[^\n]{0,60}capacity)|you(?:'|’)?re out of (?:extra )?(?:usage|credits))/i;

/** The limit a tool's screen says is reached now; null when it says none. */
export function limitReachedOn(
  lines: readonly string[],
  now: number,
): { limit: string; resetsAt: number | null } | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!TOOL_SAYS_OUT.test(lines[i]!)) continue;
    // The reset is often on the next line of a narrow screen.
    const said = lines.slice(i, i + 2).join(" ");
    const { resetsAt } = quotaFromText(said, "screen", now);
    const delay =
      /(?:(?:try again|retry) in|reset after)\s+((?:\d+(?:\.\d+)?\s*(?:days?|hours?|minutes?|seconds?|[dhms])\s*)+)/i.exec(
        said,
      )?.[1];
    const units: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1 };
    const seconds = [...(delay ?? "").matchAll(/(\d+(?:\.\d+)?)\s*([dhms])[a-z]*/gi)].reduce(
      (sum, [, count, unit]) => sum + Number(count) * (units[unit!.toLowerCase()] ?? 0),
      0,
    );
    return {
      limit: limitName(said),
      resetsAt: resetsAt ?? (seconds > 0 ? now + seconds * 1000 : null),
    };
  }
  return null;
}

/** Which limit it is, in words: "weekly limit", "5-hour limit", "limit". */
export function limitName(text: string | null | undefined, minutes?: number | null): string {
  if (minutes === 10080 || /weekly/i.test(text ?? "")) return "weekly limit";
  if (minutes === 300 || /5.?hour|session limit/i.test(text ?? "")) return "5-hour limit";
  if (minutes === 1440 || /daily/i.test(text ?? "")) return "daily limit";
  return "limit";
}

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
  const resetsAt = resetClockIn(detail, now) ?? (reset ? parseReset(reset, now) : null);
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
  const month = MONTHS.indexOf(named[1]!.toLowerCase());
  if (month < 0) return null;
  const day = Number(named[2]);
  const hour = named[3] ? Number(named[3]) : 0;
  const minute = named[4] ? Number(named[4]) : 0;
  const year = new Date(now).getUTCFullYear();
  let at = Date.UTC(year, month, day, hour, minute);
  if (at < now - 24 * 60 * 60_000) at = Date.UTC(year + 1, month, day, hour, minute);
  return at;
}
