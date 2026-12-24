// Cron target — revert lapsed OrangeCat/BTC-rail passes to free.
//
// A pass has an end and does not renew by itself: the grant sets
// users.plan_expires_at, and this sweep puts everyone past it back on free. A
// plan without an end is untouched. It also gives the AI time a running pass
// is still owed (lib/billing/grant-pass). Idempotent: a second run finds
// nothing.
//
// Schedule: daily (systemd timer, scripts/install-hetzner-crons.sh).

import { type NextRequest, NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { downgradeExpiredPlanUsers, listPassesEndingBefore } from "@/db/queries/billing-grants";
import { logDebug } from "@/db/queries/debug-logs";
import { mailPassEnded, mailPassesEnding, mailReservationsOpened } from "@/lib/billing/pass-mails";
import { giveOwedEngineTime } from "@/lib/billing/grant-pass";
import { endPlanEngine } from "@/lib/plan-engine/grant";

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  // Read before the sweep: afterwards nobody can say which plan it was.
  const now = new Date();
  const lapsed = await listPassesEndingBefore(new Date(0), now);
  const ids = await downgradeExpiredPlanUsers(now);
  // The key already stopped at its own expires_at at OpenRouter; this switches
  // it off and removes the "Your plan" row so nothing shows a dead provider.
  for (const id of ids) await endPlanEngine(id);
  const downgraded = ids.length;
  // AI time that fell due this month, or could not be given when it did. After
  // the sweep: a pass that has ended is owed nothing more.
  const engineGiven = await giveOwedEngineTime(now).catch(() => 0);
  // Mail comes last and never fails the sweep.
  for (const pass of lapsed)
    if (ids.includes(pass.userId)) await mailPassEnded(pass).catch(() => false);
  const endingTold = await mailPassesEnding(now).catch(() => 0);
  const openTold = await mailReservationsOpened().catch(() => 0);
  await logDebug({
    source: "crons/downgrade-expired-plans",
    level: "info",
    message: "expired-pass sweep",
    meta: { downgraded, engineGiven, endingTold, openTold },
  }).catch(() => {});
  return NextResponse.json({ ok: true, downgraded });
}
