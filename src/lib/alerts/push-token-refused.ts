/**
 * One loud alert when GitHub refuses the token coding sessions push with.
 *
 * A revoked GITHUB_ORG_TOKEN (or the person's token handed out by
 * /api/control/workspace-source) fails every clone, fetch and push of every
 * lane, and each failure used to be one more raw git error in one more run
 * (2026-12-13). The runner now words it "GitHub refused the push token"
 * (lib/git-token-refused); when an ack or a run's close says so, this raises
 * one urgent alert, at most once an hour per account, through the alerts
 * table the bell and /system read.
 */
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { alerts } from "@/db/schema";
import { insertActiveAlertOnce } from "@/db/queries/alerts";
import { saysTokenRefused } from "@/lib/git-token-refused";

export const PUSH_TOKEN_ALERT_TYPE = "push_token_refused";

/** The fewest minutes between two of these alerts for one account. */
export const PUSH_TOKEN_ALERT_EVERY_MS = 60 * 60_000;

/** Pure: may another alert go up, given when the last one did? */
export function mayRaiseAgain(lastRaisedAt: Date | null, nowMs: number): boolean {
  return !lastRaisedAt || nowMs - lastRaisedAt.getTime() >= PUSH_TOKEN_ALERT_EVERY_MS;
}

/** The alert row for a refused push token. Pure; exported for the test. */
export function pushTokenAlert(userId: string, where: { projectKey?: string | null }) {
  return {
    userId,
    type: PUSH_TOKEN_ALERT_TYPE,
    severity: "urgent",
    title: "GitHub refused the push token",
    description:
      "Coding sessions push with the server's GitHub token, and GitHub refused it" +
      (where.projectKey ? ` (last seen on ${where.projectKey})` : "") +
      ": sessions cannot clone or push until it is replaced. Settings shows whether it works now.",
    actionUrl: "/settings#account",
    metadata: { projectKey: where.projectKey ?? null },
  };
}

/**
 * Raise the alert when `failureText` says the push token was refused.
 * Fire-and-forget at call sites; never throws.
 */
export async function notePushTokenRefused(
  userId: string,
  failureText: string | null | undefined,
  where: { projectKey?: string | null } = {},
): Promise<boolean> {
  if (!saysTokenRefused(failureText)) return false;
  try {
    const [last] = await db
      .select({ createdAt: alerts.createdAt })
      .from(alerts)
      .where(and(eq(alerts.userId, userId), eq(alerts.type, PUSH_TOKEN_ALERT_TYPE)))
      .orderBy(desc(alerts.createdAt))
      .limit(1);
    if (!mayRaiseAgain(last?.createdAt ?? null, Date.now())) return false;
    return (await insertActiveAlertOnce(pushTokenAlert(userId, where))) !== null;
  } catch (e) {
    console.warn("[push-token-refused] could not raise the alert:", (e as Error).message);
    return false;
  }
}
