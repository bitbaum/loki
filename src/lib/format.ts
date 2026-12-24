/**
 * Single source of truth for value formatting: money and BTC.
 *
 * Date formatting lives in `lib/dates.ts` (deadlineLabel, compactRelativeDate,
 * timeAgo, secondsAgo, toLocalDateStr) — keep them separate so calendar-aware
 * helpers don't pull in Intl currency tables on the cold path.
 *
 * All locale-aware helpers consume APP_LOCALE so a single env var retones the
 * thousands separator, decimal mark, and currency placement across the app.
 */
import { APP_LOCALE } from "@/lib/constants";

const COMPACT_CURRENCY_SUFFIX = new Set(["CHF", "EUR", "USD", "GBP", "JPY"]);

/**
 * "12.34 CHF" / "9.99 USD" — amount + 3-letter currency code, always with two
 * decimals (locale-formatted), always with a trailing currency symbol so eye
 * scanning down a column of mixed currencies stays aligned.
 *
 * Why suffix instead of Intl.NumberFormat({ style: 'currency' }): the built-in
 * currency style places the symbol per the locale's rules (e.g. "CHF 9.99" in
 * de-CH) which destroys right-aligned column readability. We always want the
 * symbol last.
 */
export function formatMoney(
  amount: number | string | null | undefined,
  currency: string | null | undefined,
): string {
  if (amount === null || amount === undefined) return "—";
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(n)) return "—";
  const code = (currency ?? "").toUpperCase();
  const body = new Intl.NumberFormat(APP_LOCALE, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
  if (!code) return body;
  return COMPACT_CURRENCY_SUFFIX.has(code) ? `${body} ${code}` : `${body} ${code}`;
}

/**
 * "0.0021" / "1.5" — BTC amount with trailing zeros trimmed, never a bare "0".
 *
 * Two components had grown their own `toFixed(8).replace(...)` chain; the
 * project-profile copy printed a bare `0` under a "Confirmed on OrangeCat"
 * headline when nothing had been funded, because trimming every zero off
 * "0.00000000" leaves an empty string. Amounts below one satoshi report as
 * "<0.00000001" rather than rounding down to a confident zero.
 */
export function formatBtc(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  if (value < 0.00000001) return "<0.00000001";
  const trimmed = value.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
  return trimmed || "0";
}
