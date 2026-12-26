// Cron target: does every decision have its place in a plan? Decisions are
// notes any AI session leaves (loki_handoff_write, kind "decision"). Those not
// in a plan and not set aside make one Inbox line per account. Reads the
// database only: no model, no GitHub.
//
// Schedule: daily 06:15 UTC (scripts/install-hetzner-crons.sh).

import { NextResponse, type NextRequest } from "next/server";
import {
  dismissActiveAlertsByType,
  listRecentAlertsOfType,
  refreshOrInsertActiveAlert,
} from "@/db/queries/alerts";
import { logDebug } from "@/db/queries/debug-logs";
import { loadOpenDecisions } from "@/db/queries/prd-decisions";
import { getAllDistinctUserIds, getUserProjects } from "@/db/queries/user-projects";
import { requireCronAuth } from "@/lib/cron-auth";
import { isDemoUserId } from "@/lib/demo-guard";
import { decisionLine, mayRaiseDecisions } from "@/lib/prd/decided";
import { projectStateKeys } from "@/lib/project-build-status";

const ALERT_TYPE = "decision_not_planned";
const REMEMBER_MS = 60 * 86_400_000;

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const summary = { users: 0, told: 0, failed: 0 };
  for (const userId of await getAllDistinctUserIds()) {
    if (await isDemoUserId(userId)) continue;
    summary.users++;
    try {
      const open = [];
      for (const p of await getUserProjects(userId)) {
        const decisions = await loadOpenDecisions(userId, projectStateKeys(p));
        if (decisions.length > 0) open.push({ project: p.name, id: p.entityProjectId, decisions });
      }
      const line = decisionLine(open);
      if (!line) {
        await dismissActiveAlertsByType(userId, ALERT_TYPE);
        continue;
      }
      const before = await listRecentAlertsOfType(
        userId,
        ALERT_TYPE,
        new Date(Date.now() - REMEMBER_MS),
      );
      if (!mayRaiseDecisions(before, line.newest)) continue;
      const first = open.find((p) => p.id);
      await refreshOrInsertActiveAlert(
        {
          userId,
          type: ALERT_TYPE,
          severity: "info",
          title: line.title,
          description: line.description,
          actionUrl: first ? `/projects/${first.id}?tab=prd#prd` : "/projects",
          metadata: { count: line.count },
        },
        { renew: (was) => typeof was?.count === "number" && line.count > was.count },
      );
      summary.told++;
    } catch (err) {
      summary.failed++;
      await logDebug({
        source: "crons/check-decisions",
        level: "error",
        message: err instanceof Error ? err.message.slice(0, 200) : "failed",
      });
    }
  }
  await logDebug({
    source: "crons/check-decisions",
    level: "info",
    message: `Read ${summary.users} account(s): ${summary.told} told, ${summary.failed} failed`,
    meta: summary,
  });
  return NextResponse.json({ ok: true, ...summary });
}
