/**
 * The code a machine filled into the address, "#BCDF-2345", on its way to the
 * question "Add this computer?" (PairByCode). Somebody who is not signed in is
 * sent to sign in first, where the "#" is lost: the code is kept in this
 * browser until the question has it, for ten minutes at most, which is as long
 * as a code is good. It adds nothing by itself; the yes is still the person's.
 */
const KEY = "loki:pair-code";
const GOOD_FOR = 10 * 60_000;
const CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function codeInAddress(hash: string): string | null {
  const code = hash.replace(/^#/, "");
  return CODE.test(code) ? code : null;
}

export function keepCode(code: string, now = Date.now()): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ code, until: now + GOOD_FOR }));
  } catch {
    // Not kept: the code can still be typed.
  }
}

/** The kept code, once. */
export function takeCode(now = Date.now()): string | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    window.localStorage.removeItem(KEY);
    const kept = JSON.parse(raw) as { code?: unknown; until?: unknown };
    const good = typeof kept.until === "number" && kept.until > now;
    return good && typeof kept.code === "string" ? codeInAddress(kept.code) : null;
  } catch {
    return null;
  }
}
