// Cron target: plan items that shipped are looked at on the live site
// (R49, R51, R52). Loki's own browser opens the pages an item's words name, at
// phone and computer width, and keeps what it saw; a page that broke since puts
// its item back in the open queue. Facts only: it calls no model.
//
// Schedule: every fifteen minutes (scripts/install-hetzner-crons.sh), two
// items at a time, because each look opens a browser on this box.
import { type NextRequest, NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { logDebug } from "@/db/queries/debug-logs";
import { checkDueItems } from "@/lib/live-check/check-due";

/** Two items, three pages each at two sizes. */
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  const report = await checkDueItems();
  if (report.looked || report.noBrowser) {
    await logDebug({
      source: "crons/check-live-items",
      level: report.failed.length > 0 || report.noBrowser ? "warn" : "info",
      message: report.noBrowser
        ? "Live check: this server has no browser, so nothing was looked at"
        : `Live check: ${report.looked} looked at, ${report.failed.length} not working`,
      meta: report,
    }).catch(() => {});
  }
  return NextResponse.json({ ok: true, ...report });
}
