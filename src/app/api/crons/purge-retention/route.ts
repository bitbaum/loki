import { type NextRequest, NextResponse } from "next/server";
import { logDebug } from "@/db/queries/debug-logs";
import { purgeRetention } from "@/db/queries/retention";
import { purgeOldPaymentRecords, purgeScheduledAccounts } from "@/db/queries/account-deletion";
import { requireCronAuth } from "@/lib/cron-auth";

/**
 * Cron job target, daily (scripts/install-hetzner-crons.sh). Keeps the
 * 90-day promise on client addresses (/privacy, db/queries/retention.ts):
 * the shell audit's IPs fade, expired sign-in sessions go. No model is called.
 */
export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  try {
    const result = await purgeRetention();
    // Accounts whose 30 days after asking to delete are over (PRD 6.12).
    const deletedAccounts = await purgeScheduledAccounts();
    const oldPayments = await purgeOldPaymentRecords();
    logDebug({
      source: "crons/purge-retention",
      level: "info",
      message: `Retention purge: ${result.auditIps} audit IPs cleared, ${result.expiredSessions} expired sessions deleted, ${deletedAccounts} accounts deleted after their 30 days, ${oldPayments} old payment records deleted`,
      meta: { ...result, deletedAccounts, oldPayments },
    });
    return NextResponse.json({ ok: true, ...result, deletedAccounts, oldPayments });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logDebug({
      source: "crons/purge-retention",
      level: "error",
      message: `Retention purge failed: ${message}`,
      meta: {},
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
