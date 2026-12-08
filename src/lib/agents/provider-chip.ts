/**
 * The provider panel as ONE chip in the session header: a dot and one word.
 *
 * 6 Dec 2026 (owner, on a phone): the panel was five rows with five Sign in
 * buttons stacked above the session, Grok and Cursor among them as if they
 * were development agents. Now the header says one word, the rows are one tap
 * behind it, and a banner appears only when the session in front of you
 * cannot work until someone signs in.
 *
 * Pure: panel rows (lib/agents/provider-auth) in, words out.
 */
import { FAILOVER_ORDER, type PanelRowView, type PanelTone } from "./provider-auth";

/** The providers that do development work — the only rows the sheet lists. */
export function developmentRows(rows: readonly PanelRowView[]): PanelRowView[] {
  const dev: readonly string[] = FAILOVER_ORDER;
  return rows.filter((r) => dev.includes(r.id) && !r.locked);
}

export type ProviderChip = { word: "Ready" | "Sign in" | "Expiring"; tone: PanelTone };

/**
 * One word for the header chip. A spare provider that is signed out (Codex,
 * most days) is not news: the chip turns amber only when nothing can work,
 * or when a sign-in is about to end.
 */
export function providerChip(rows: readonly PanelRowView[]): ProviderChip {
  const dev = developmentRows(rows);
  if (dev.some((r) => r.warn && r.status.state === "expires"))
    return { word: "Expiring", tone: "warning" };
  const signedIn = dev.some((r) => r.status.state === "signed_in" || r.status.state === "expires");
  if (!signedIn) return { word: "Sign in", tone: "warning" };
  return { word: "Ready", tone: "positive" };
}

export type ProviderNeed = { id: PanelRowView["id"]; line: string; action: string };

/**
 * The one banner, or null: only when the provider the current session runs
 * on is signed out or about to expire, and a press would fix it.
 */
export function sessionProviderNeed(
  rows: readonly PanelRowView[],
  agentId: string | null | undefined,
  now = Date.now(),
): ProviderNeed | null {
  if (!agentId) return null;
  const row = developmentRows(rows).find((r) => r.id === agentId);
  if (!row || !row.canSignIn || !row.action) return null;
  const line =
    row.status.state === "expires"
      ? `${row.label}'s sign-in ends ${inDays(row.status.expiresAt, now)}.`
      : `${row.label} is signed out, so this session cannot work.`;
  return { id: row.id, line, action: row.action };
}

/** "today", "tomorrow", "in 3 days" — a date reads as a countdown here. */
function inDays(iso: string, now: number): string {
  const days = Math.ceil((Date.parse(iso) - now) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}
