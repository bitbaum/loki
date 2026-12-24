/**
 * What the last look at a site says (R123): up, down with what came back, or
 * not looked at, because Loki's own guard would not connect to the address.
 */
import { earlierWhen } from "@/lib/session-end";

export type SiteCheck = {
  /** The address that was looked at. */
  url: string;
  /** Its HTTP status; null when nothing answered. */
  status: number | null;
  error: string | null;
  at: string;
};

/** Starts the stored error of a check that never reached the site. */
const NOT_CHECKED = "not checked: ";

export function notCheckedError(reason: string): string {
  return NOT_CHECKED + reason;
}

export function wasNotChecked(error: string | null | undefined): boolean {
  return Boolean(error?.startsWith(NOT_CHECKED));
}

/** Up, down, or null when nobody has really looked. */
export function siteOkOf(ok: boolean | null, error: string | null | undefined): boolean | null {
  return wasNotChecked(error) ? null : ok;
}

const hostOf = (check: SiteCheck) => check.url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** How a site with a public address is, when it is not known to be down. */
export function siteUpLine(check: SiteCheck | null | undefined): string {
  if (check && wasNotChecked(check.error)) return `Could not check ${hostOf(check)}`;
  if (check?.status === 401) return "Live, asks for a sign-in";
  return "Live";
}

export function siteDownLine(check: SiteCheck | null | undefined, now?: number): string {
  if (!check) return "Site is down";
  const host = hostOf(check);
  const result = check.status ? `answered ${check.status}` : "did not answer";
  const at = earlierWhen(check.at, now);
  return `Site is down: ${host} ${result}${at ? `, ${at}` : ""}`;
}
