import { randomBytes } from "crypto";
import { db } from "@/db";
import { agentTokens, type AgentToken } from "@/db/schema";
import { eq, and, or, isNull, lt } from "drizzle-orm";
import { DAY_MS } from "@/lib/constants/time";
import {
  DEFAULT_MINT_SCOPE,
  SURFACE_SCOPES,
  agentTokenPrefix,
  expiryForScope,
  hashAgentToken,
  type AgentTokenScope,
  type MintableScope,
} from "@/lib/agent-token-scope";
import { findAgentTokenRow, tokenUsableHere, type AgentTokenRow } from "@/lib/agent-token-lookup";

export function generateToken(): string {
  return "ck_" + randomBytes(32).toString("hex");
}

/**
 * Mint a token. The plaintext is returned once and never stored: the row keeps
 * only its SHA-256 and an 8-character display prefix. New tokens always have a
 * scope and an expiry (lib/agent-token-scope.ts).
 */
export async function createAgentToken(
  userId: string,
  label: string,
  orgId?: string | null,
  scope: MintableScope = DEFAULT_MINT_SCOPE,
): Promise<{ token: string; record: AgentToken }> {
  const token = generateToken();
  const [record] = await db
    .insert(agentTokens)
    .values({
      token: null,
      tokenHash: hashAgentToken(token),
      tokenPrefix: agentTokenPrefix(token),
      scope,
      expiresAt: expiryForScope(scope),
      label,
      userId,
      orgId: orgId ?? null,
    })
    .returning();
  return { token, record };
}

export async function listAgentTokens(userId: string): Promise<AgentToken[]> {
  return db
    .select()
    .from(agentTokens)
    .where(eq(agentTokens.userId, userId))
    .orderBy(agentTokens.createdAt);
}

export async function deleteAgentToken(id: string, userId: string): Promise<void> {
  await db.delete(agentTokens).where(and(eq(agentTokens.id, id), eq(agentTokens.userId, userId)));
}

/**
 * Delete event-stream tokens that haven't been touched in `olderThanMs`
 * (default 30 days). Used by the daily hygiene cron to keep the
 * agent_tokens table bounded.
 *
 * Returns the number of rows deleted, for telemetry. Other label values
 * ("Fleet Runner (auto)", custom-named tokens) are NEVER touched —
 * removing them would break the runner silently.
 */
export async function deleteStaleEventStreamTokens(
  olderThanMs: number = 30 * DAY_MS,
): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const result = await db
    .delete(agentTokens)
    .where(
      and(
        eq(agentTokens.label, "event-stream"),
        or(
          and(isNull(agentTokens.lastUsedAt), lt(agentTokens.createdAt, cutoff)),
          lt(agentTokens.lastUsedAt, cutoff),
        ),
      ),
    )
    .returning({ id: agentTokens.id });
  return result.length;
}

const rowColumns = {
  id: agentTokens.id,
  userId: agentTokens.userId,
  orgId: agentTokens.orgId,
  scope: agentTokens.scope,
  expiresAt: agentTokens.expiresAt,
};

/** Resolve a presented ck_ token to its row (hash first, then the null-hash plaintext fallback). */
export function lookupAgentToken(token: string): Promise<AgentTokenRow | null> {
  return findAgentTokenRow(token, {
    byHash: async (hash) => {
      const [row] = await db
        .select(rowColumns)
        .from(agentTokens)
        .where(eq(agentTokens.tokenHash, hash))
        .limit(1);
      return row ?? null;
    },
    byLegacyPlaintext: async (plain) => {
      const [row] = await db
        .select(rowColumns)
        .from(agentTokens)
        .where(and(isNull(agentTokens.tokenHash), eq(agentTokens.token, plain)))
        .limit(1);
      return row ?? null;
    },
    backfill: async (id, plain) => {
      await db
        .update(agentTokens)
        .set({
          tokenHash: hashAgentToken(plain),
          tokenPrefix: agentTokenPrefix(plain),
          token: null,
        })
        .where(eq(agentTokens.id, id));
    },
  });
}

/**
 * Validates a bearer token for ONE surface and returns the associated userId,
 * or null if unknown, expired, or of a scope that surface does not accept.
 * Defaults to the general API's scopes; MCP, runner and the token-session
 * exchange pass their own (SURFACE_SCOPES).
 */
export async function validateAgentToken(
  token: string,
  accepted: readonly AgentTokenScope[] = SURFACE_SCOPES.api,
): Promise<{ userId: string; orgId: string | null } | null> {
  // An SSE ticket (sst_) is a bridge-only credential, never an agent token;
  // findAgentTokenRow refuses it (and anything not ck_) on sight.
  const row = await lookupAgentToken(token);
  if (!row || !tokenUsableHere(row, accepted)) return null;

  // Touch lastUsedAt (fire-and-forget, don't await).
  db.update(agentTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(agentTokens.id, row.id))
    .catch(() => {});

  return { userId: row.userId, orgId: row.orgId };
}
