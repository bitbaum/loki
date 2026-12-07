import { type NextRequest, NextResponse } from "next/server";
import { logDebug } from "@/db/queries/debug-logs";
import { purgeRetention } from "@/db/queries/retention";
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
    logDebug({
      source: "crons/purge-retention",
      level: "info",
      message: `Retention purge: ${result.auditIps} audit IPs cleared, ${result.expiredSessions} expired sessions deleted`,
      meta: { ...result },
    });
    return NextResponse.json({ ok: true, ...result });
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
