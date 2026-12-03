import { randomBytes } from "crypto";
import { db } from "@/db";
import { agentTokens, type AgentToken } from "@/db/schema";
import { eq, and, or, gt, isNull, lt } from "drizzle-orm";
import { DAY_MS } from "@/lib/constants/time";
import { isSseTicket } from "@/lib/sse-ticket";

export function generateToken(): string {
  return "ck_" + randomBytes(32).toString("hex");
}

export async function createAgentToken(
  userId: string,
  label: string,
  orgId?: string | null,
): Promise<{ token: string; record: AgentToken }> {
  const token = generateToken();
  const [record] = await db
    .insert(agentTokens)
    .values({ token, label, userId, orgId: orgId ?? null })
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

/** Validates a bearer token and returns the associated userId, or null if invalid/expired. */
export async function validateAgentToken(
  token: string,
): Promise<{ userId: string; orgId: string | null } | null> {
  // An SSE ticket (sst_) is a bridge-only credential, never an agent token.
  // It could not match a row below anyway; refuse it on sight so that stays true.
  if (isSseTicket(token) || !token.startsWith("ck_")) return null;
  const now = new Date();
  const [row] = await db
    .select({ id: agentTokens.id, userId: agentTokens.userId, orgId: agentTokens.orgId })
    .from(agentTokens)
    .where(
      and(
        eq(agentTokens.token, token),
        or(isNull(agentTokens.expiresAt), gt(agentTokens.expiresAt, now)),
      ),
    )
    .limit(1);

  if (!row) return null;

  // Touch lastUsedAt (fire-and-forget, don't await).
  db.update(agentTokens)
    .set({ lastUsedAt: now })
    .where(eq(agentTokens.id, row.id))
    .catch(() => {});

  return { userId: row.userId, orgId: row.orgId };
}
