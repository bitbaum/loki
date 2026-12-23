/** "Site is down" with what was looked at, when, and what came back (R123). */
import { earlierWhen } from "@/lib/session-end";

export type SiteCheck = {
  /** The address that was looked at. */
  url: string;
  /** Its HTTP status; null when nothing answered. */
  status: number | null;
  error: string | null;
  at: string;
};

export function siteDownLine(check: SiteCheck | null | undefined, now?: number): string {
  if (!check) return "Site is down";
  const host = check.url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  const result = check.status ? `answered ${check.status}` : "did not answer";
  const at = earlierWhen(check.at, now);
  return `Site is down: ${host} ${result}${at ? `, ${at}` : ""}`;
}
