/**
 * The 90-day retention on client addresses (Skif DLE-24 S6, /privacy):
 *
 * - shell_audit_events.ip: nulled on rows older than 90 days. The row itself
 *   stays (the audit trail only grows: who, when, what door); only "from
 *   where" fades. This is the ONE write to the trail besides its inserts
 *   (scripts/test/shell-routes.ts allows exactly it).
 * - auth_sessions: a session that expired more than 90 days ago is deleted,
 *   and its ip_address (filled since this PR, the column since 0130) with it.
 *
 * Daily, from crons/purge-retention (scripts/install-hetzner-crons.sh).
 */
import { and, isNotNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { shellAuditEvents } from "@/db/schema";
import { authSessions } from "@/db/schema/accountkit";

export const IP_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export function retentionCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - IP_RETENTION_DAYS * DAY_MS);
}

/** Both statements, built but not run, so a test can read their SQL. */
export function retentionQueries(now: Date = new Date()) {
  const cut = retentionCutoff(now);
  return {
    auditIps: db
      .update(shellAuditEvents)
      .set({ ip: null })
      .where(and(lt(shellAuditEvents.createdAt, cut), isNotNull(shellAuditEvents.ip)))
      .returning({ id: shellAuditEvents.id }),
    expiredSessions: db
      .delete(authSessions)
      .where(lt(authSessions.expiresAt, cut))
      .returning({ id: authSessions.id }),
  };
}

export type RetentionResult = { auditIps: number; expiredSessions: number };

export async function purgeRetention(now: Date = new Date()): Promise<RetentionResult> {
  const q = retentionQueries(now);
  const auditIps = (await q.auditIps).length;
  const expiredSessions = (await q.expiredSessions).length;
  return { auditIps, expiredSessions };
}
