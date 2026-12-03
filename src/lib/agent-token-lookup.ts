/**
 * Resolving a presented `ck_` token to a row, and deciding whether the row may
 * be used here. Pure over injected lookups so it is testable without a database
 * (src/db/queries/agent-tokens.ts supplies the real ones).
 *
 * Lookup order: by hash first. A plaintext fallback exists ONLY for rows whose
 * token_hash is still null (written by an old app instance during a deploy
 * window); on such a hit the hash is written and the plaintext nulled.
 */
import { hashAgentToken, type AgentTokenScope } from "@/lib/agent-token-scope";
import { isSseTicket } from "@/lib/sse-ticket";

export type AgentTokenRow = {
  id: string;
  userId: string;
  orgId: string | null;
  scope: string;
  expiresAt: Date | null;
};

export type AgentTokenLookups = {
  byHash: (hash: string) => Promise<AgentTokenRow | null>;
  /** Rows with token_hash IS NULL and this plaintext. */
  byLegacyPlaintext: (token: string) => Promise<AgentTokenRow | null>;
  /** Write the hash and prefix, null the plaintext. */
  backfill: (id: string, token: string) => Promise<void>;
};

export async function findAgentTokenRow(
  token: string,
  lookups: AgentTokenLookups,
): Promise<AgentTokenRow | null> {
  if (!token.startsWith("ck_") || isSseTicket(token)) return null;
  const hit = await lookups.byHash(hashAgentToken(token));
  if (hit) return hit;
  const legacy = await lookups.byLegacyPlaintext(token);
  if (!legacy) return null;
  void lookups.backfill(legacy.id, token).catch(() => {});
  return legacy;
}

/** Live (not expired) and of a scope this surface accepts. */
export function tokenUsableHere(
  row: AgentTokenRow,
  accepted: readonly AgentTokenScope[],
  now: Date = new Date(),
): boolean {
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return false;
  return (accepted as readonly string[]).includes(row.scope);
}
