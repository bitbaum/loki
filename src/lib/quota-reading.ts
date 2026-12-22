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
  const resetsAt = reset && Number.isFinite(Date.parse(reset)) ? Date.parse(reset) : null;
  return { remaining, resetsAt, out, source, readAt: now };
}
