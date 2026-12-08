// Cron target — revert lapsed OrangeCat/BTC-rail passes to free.
//
// Bitcoin passes are time-boxed (no native recurring): the entitlement webhook
// sets users.plan_expires_at = now + period. This janitor downgrades any user
// whose expiry has passed back to free. Stripe subscribers (plan_expires_at
// null) are untouched — they manage their own lifecycle. Idempotent: a second
// run finds nothing.
//
// Schedule: daily (systemd timer, scripts/install-hetzner-crons.sh).

import { type NextRequest, NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { downgradeExpiredPlanUsers } from "@/db/queries/billing-grants";
import { logDebug } from "@/db/queries/debug-logs";
import { endPlanEngine } from "@/lib/plan-engine/grant";

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const ids = await downgradeExpiredPlanUsers();
  // The key already stopped at its own expires_at at OpenRouter; this switches
  // it off and removes the "Your plan" row so nothing shows a dead provider.
  for (const id of ids) await endPlanEngine(id);
  const downgraded = ids.length;
  await logDebug({
    source: "crons/downgrade-expired-plans",
    level: "info",
    message: "expired-pass sweep",
    meta: { downgraded },
  }).catch(() => {});
  return NextResponse.json({ ok: true, downgraded });
}
