/**
 * Per-project draft persistence for the custom prompt input.
 *
 * Problem we're solving: if a /api/inject POST fails silently (auth expiry,
 * 500, network drop), the user's typed text would be lost when they navigate
 * away or close the page. Persisting to localStorage on every keystroke means
 * the draft survives a failed submit, a tab close, or a refresh — they can
 * always recover what they tried to send.
 *
 * Cleared explicitly on a confirmed-successful send (200 response from
 * /api/inject). Reads return "" when localStorage is unavailable (SSR or
 * private-browsing) — best-effort, no error states bubble out.
 */
import { DRAFT_STORAGE_PREFIX, LEGACY_DRAFT_STORAGE_PREFIX } from "@/config/brand-storage";

function keys(tab: string): [string, string] {
  return [`${DRAFT_STORAGE_PREFIX}${tab}`, `${LEGACY_DRAFT_STORAGE_PREFIX}${tab}`];
}

export function getDraft(tab: string): string {
  if (typeof window === "undefined") return "";
  try {
    const [current, legacy] = keys(tab);
    return window.localStorage.getItem(current) ?? window.localStorage.getItem(legacy) ?? "";
  } catch {
    return "";
  }
}

const writtenKey = (tab: string) => `${keys(tab)[0]}:at`;

/** When the kept words were last changed; null when that was not recorded. */
export function draftWrittenAt(tab: string): number | null {
  if (typeof window === "undefined") return null;
  try {
    const at = Number(window.localStorage.getItem(writtenKey(tab)));
    return at > 0 ? at : null;
  } catch {
    return null;
  }
}

export function setDraft(tab: string, text: string): void {
  if (typeof window === "undefined") return;
  try {
    const [current, legacy] = keys(tab);
    if (text.trim()) {
      window.localStorage.setItem(current, text);
      window.localStorage.setItem(writtenKey(tab), String(Date.now()));
      window.localStorage.removeItem(legacy);
    } else {
      window.localStorage.removeItem(writtenKey(tab));
      window.localStorage.removeItem(current);
      window.localStorage.removeItem(legacy);
    }
  } catch {
    /* localStorage full, denied, or unsupported — fail silent */
  }
}

export function clearDraft(tab: string): void {
  if (typeof window === "undefined") return;
  try {
    const [current, legacy] = keys(tab);
    window.localStorage.removeItem(writtenKey(tab));
    window.localStorage.removeItem(current);
    window.localStorage.removeItem(legacy);
  } catch {
    /* ignore */
  }
}
