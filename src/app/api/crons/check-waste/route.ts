// Cron target: what the last day of checks wasted, across every project of
// each account (lib/waste/day-read, PRD compute-continuity R957). At most three
// Inbox lines, each with one press. Asks GitHub two questions per project and
// no model.
//
// Schedule: daily 06:25 UTC (scripts/install-hetzner-crons.sh).

import { NextResponse, type NextRequest } from "next/server";
import { logDebug } from "@/db/queries/debug-logs";
import { getAllDistinctUserIds } from "@/db/queries/user-projects";
import { requireCronAuth } from "@/lib/cron-auth";
import { isDemoUserId } from "@/lib/demo-guard";
import { tellWasteOfTheDay } from "@/lib/waste/day-read";

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;
  const summary = { users: 0, notConnected: 0, findings: 0, failed: 0 };
  for (const userId of await getAllDistinctUserIds()) {
    if (await isDemoUserId(userId)) continue;
    summary.users++;
    try {
      const found = await tellWasteOfTheDay(userId);
      if (found === null) summary.notConnected++;
      else summary.findings += found;
    } catch (err) {
      summary.failed++;
      await logDebug({
        source: "crons/check-waste",
        level: "error",
        message: err instanceof Error ? err.message.slice(0, 200) : "failed",
      });
    }
  }
  await logDebug({
    source: "crons/check-waste",
    level: "info",
    message: `Read ${summary.users} account(s): ${summary.findings} finding(s), ${summary.failed} failed`,
    meta: summary,
  });
  return NextResponse.json({ ok: true, ...summary });
}
