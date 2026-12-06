import { type NextRequest, NextResponse } from "next/server";
import { logDebug } from "@/db/queries/debug-logs";
import { purgeWaitlist } from "@/db/queries/waitlist";
import { requireCronAuth } from "@/lib/cron-auth";

/**
 * Cron job target, daily (scripts/install-hetzner-crons.sh). Keeps the
 * waitlist's retention promise (/privacy#waitlist, lib/waitlist.ts):
 * unconfirmed entries after 30 days, every entry 12 months after consent, an
 * entry as soon as its address has an account, and rate-limit rows after a day.
 * No model is called.
 */
export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  try {
    const result = await purgeWaitlist();
    logDebug({
      source: "crons/purge-waitlist",
      level: "info",
      message: `Waitlist purge: ${result.unconfirmed} unconfirmed, ${result.retention} past retention, ${result.signedUp} signed up, ${result.rateRows} rate rows`,
      meta: { ...result },
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logDebug({
      source: "crons/purge-waitlist",
      level: "error",
      message: `Waitlist purge failed: ${message}`,
      meta: {},
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
