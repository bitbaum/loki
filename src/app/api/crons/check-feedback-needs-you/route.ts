// Cron — feedback that Needs you announces itself on Telegram.
//
// Implement that never got a PTY, a stalled agent, or a fix waiting for
// Check live / Confirm used to sit silent until someone opened Feedback.
// Boss-mode: ping when the flag goes up (same raise/refresh/resolve pattern
// as check-pending-approvals).
//
// The same tick follows chat builds to live (lib/run-follow-notify), and
// closes website builds the server lost, so whoever asked is told.
//
// Schedule: every 15 min at :05 (systemd timer, scripts/install-hetzner-crons.sh).

import { type NextRequest, NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { logDebug } from "@/db/queries/debug-logs";
import { syncFeedbackNeedsYou } from "@/lib/feedback/notify-needs-you";
import { autoRetryStuckFeedbackQueues } from "@/lib/feedback/retry-queued";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { siteFeedback } from "@/db/schema";
import { decisionNoticeFor } from "@/lib/feedback/notify-new";
import { retryHeldDecisions, syncAllNoChannelAlerts } from "@/lib/notify/decision";
import { followChatRuns } from "@/lib/run-follow-notify";
import { closeLiveSessions } from "@/lib/finished-session-close";
import { closeLostSiteBuilds } from "@/lib/sites/first-site";

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const retry = await autoRetryStuckFeedbackQueues();
  // Decision notices a cap or a quiet night held: send them now. Only notices
  // the new code marked pending are looked at, so no old row is re-sent.
  const held = await retryHeldDecisions(Date.now(), async (id) => {
    const [row] = await db.select().from(siteFeedback).where(eq(siteFeedback.id, id)).limit(1);
    return row ? decisionNoticeFor(row, { requireNew: true }) : null;
  }).catch(() => ({ looked: 0, retried: 0, dropped: 0 }));
  const result = await syncFeedbackNeedsYou();
  await syncAllNoChannelAlerts();
  // The same clock follows chat builds to live: a task sent from the chat
  // was otherwise told "pull request opened" and nothing after it unless its
  // card stayed open (lib/run-follow-notify). GitHub and the site's release
  // receipt only; no model.
  const followed = await followChatRuns().catch(() => ({ looked: 0, announced: 0 }));
  // And a session whose change is live has nothing left to do (R151).
  const closed = await closeLiveSessions().catch(() => 0);
  const lostSites = await closeLostSiteBuilds().catch(() => 0);
  const didSomething =
    closed > 0 ||
    lostSites > 0 ||
    held.retried > 0 ||
    retry.retried > 0 ||
    result.raised > 0 ||
    result.pinged > 0 ||
    result.cleared > 0 ||
    followed.announced > 0;
  await logDebug({
    source: "crons/check-feedback-needs-you",
    level: didSomething ? "warn" : "info",
    message: `users ${result.users}: raised ${result.raised}, pinged ${result.pinged}, cleared ${result.cleared}`,
    meta: { ...result, retry, held, followed, closed, lostSites },
  });
  return NextResponse.json({ ok: true, ...result, retry, held, followed, closed, lostSites });
}
