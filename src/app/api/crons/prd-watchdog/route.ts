// Cron target: the watchdog of a handed-over PRD (redesign PRD 0A.2, R0.5).
//
// Every five minutes it looks at each open run that builds a PRD item. One
// that stalled is resumed in its own work folder and conversation, after the
// decision's wait (1, 5, 15 minutes; three tries in six hours); when nothing
// can continue the owner is told once (alert type prd_build_paused) and Loki
// looks again by itself. The rules are lib/prd-build/watch-run and
// lib/prd-build/watchdog. It calls no model. Then it looks at each PRD that is
// handed over (R5.2) and starts its next item when nothing of it is running.
//
// Schedule: every five minutes (scripts/install-hetzner-crons.sh). The reaper
// (reap-stale-runs, hourly) closes a quiet run after its limit; this runs
// first, so a PRD build is resumed before the reaper would close it.
import { type NextRequest, NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { logDebug } from "@/db/queries/debug-logs";
import { runHandovers } from "@/lib/prd-build/handover-run";
import { runPrdWatchdog } from "@/lib/prd-build/watch-run";

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  const report = await runPrdWatchdog();
  if (report.planned.length + report.resumed.length + report.paused.length + report.failed.length) {
    await logDebug({
      source: "crons/prd-watchdog",
      level: report.failed.length > 0 || report.paused.length > 0 ? "warn" : "info",
      message: `PRD watchdog: ${report.resumed.length} resumed, ${report.planned.length} planned, ${report.paused.length} paused, ${report.failed.length} failed`,
      meta: report,
    }).catch(() => {});
  }
  // After the stalled ones: a session that was just resumed is at work again.
  const handovers = await runHandovers();
  if (handovers.started.length + handovers.failed.length) {
    await logDebug({
      source: "crons/prd-watchdog",
      level: handovers.failed.length > 0 ? "warn" : "info",
      message: `Handed-over PRDs: ${handovers.started.length} started, ${handovers.failed.length} failed`,
      meta: handovers,
    }).catch(() => {});
  }
  return NextResponse.json({ ok: true, ...report, handovers });
}
