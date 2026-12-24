// Cron target: tells the owner what nobody has touched for 14 days, without a
// page being opened (PRD compute-continuity R941). One Inbox line per account
// for all its projects; the list behind it is /projects/left. Reads the source
// mirror only: no model, no GitHub.
//
// Schedule: daily 06:10 UTC (scripts/install-hetzner-crons.sh).

import { NextResponse, type NextRequest } from "next/server";
import {
  dismissActiveAlertsByType,
  listRecentAlertsOfType,
  refreshOrInsertActiveAlert,
} from "@/db/queries/alerts";
import { logDebug } from "@/db/queries/debug-logs";
import { getAllDistinctUserIds } from "@/db/queries/user-projects";
import { requireCronAuth } from "@/lib/cron-auth";
import { isDemoUserId } from "@/lib/demo-guard";
import { leftLine, mayRaiseLeft } from "@/lib/left-behind/alert";
import { loadLeftEverywhere } from "@/lib/left-behind/load";

const ALERT_TYPE = "left_behind";
const REMEMBER_MS = 60 * 86_400_000;

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const now = Date.now();
  const summary = { users: 0, told: 0, failed: 0 };
  for (const userId of await getAllDistinctUserIds()) {
    if (await isDemoUserId(userId)) continue;
    summary.users++;
    try {
      const before = await listRecentAlertsOfType(userId, ALERT_TYPE, new Date(now - REMEMBER_MS));
      if (!mayRaiseLeft(before, now)) continue;
      const { open, unread } = await loadLeftEverywhere(userId);
      const line = leftLine(open);
      if (!line) {
        // "Nothing" only when every project was read.
        if (unread.length === 0) await dismissActiveAlertsByType(userId, ALERT_TYPE);
        continue;
      }
      await refreshOrInsertActiveAlert(
        {
          userId,
          type: ALERT_TYPE,
          severity: "info",
          title: line.title,
          description: line.description,
          actionUrl: "/projects/left",
          metadata: { count: line.count },
        },
        { renew: (was) => typeof was?.count === "number" && line.count > was.count },
      );
      summary.told++;
    } catch (err) {
      summary.failed++;
      await logDebug({
        source: "crons/check-left-behind",
        level: "error",
        message: err instanceof Error ? err.message.slice(0, 200) : "failed",
      });
    }
  }
  await logDebug({
    source: "crons/check-left-behind",
    level: "info",
    message: `Read ${summary.users} account(s): ${summary.told} told, ${summary.failed} failed`,
    meta: summary,
  });
  return NextResponse.json({ ok: true, ...summary });
}
