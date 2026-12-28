import { getPendingActions } from "@/db/queries/actions";
import { getActiveAlertsOfTypes } from "@/db/queries/alerts";
import { isPrivateZoneLocked } from "@/lib/private-zone";
import { DECISION_ALERT_TYPES, alertDecides } from "@/config/alert-types";
import { CHECKIN_TITLE_PREFIX } from "@/lib/actions/checkin-proposal";
import { ALERT_SEVERITY } from "@/lib/constants/statuses";
import { splitAlertsByRelevance } from "@/lib/alerts/relevance";
import { alertSubjects, noticeIsToldElsewhere } from "@/lib/inbox/subject";
import { stalledSessionOf } from "@/lib/session-stall";
import { pressWords, wasteIsNow, wasteMeta } from "@/lib/waste/model";
import type { NeedsYouAlert, NeedsYouApprovals } from "@/lib/needs-you";

/**
 * The alerts that wait for the person to decide something. What only happened
 * (a fix that went live, a summary of things with lines of their own) is in the
 * bell, not here: it was counted as a decision, and the Inbox's number was too
 * high by every notice.
 *
 * Locked: an alert may carry a contact's name, so it waits for the PIN like the
 * card that used to show it did. A session that stopped before it finished
 * names a project and a machine, never a person, so it stays visible: hiding it
 * left the Inbox looking as if only failed runs counted.
 */
export async function loadNeedsYouAlerts(
  userId: string,
  locked: boolean,
  now = Date.now(),
): Promise<NeedsYouAlert[]> {
  const open = await getActiveAlertsOfTypes(userId, DECISION_ALERT_TYPES);
  // Only what is still news (lib/alerts/relevance); an alert past its window is
  // in the bell's "Earlier".
  return (
    splitAlertsByRelevance(open, now)
      .current.filter((a) => alertDecides(a.type, a.severity))
      .filter((a) => !(a.type === "notice" && noticeIsToldElsewhere(a.metadata)))
      // Over, or nobody has looked for a while: nothing is left to stop.
      .filter((a) => a.type !== "waste_now" || wasteIsNow(a.metadata, now))
      .filter((a) => !locked || a.type === "session_ended_unexpectedly")
      .map((a) => {
        const project = a.metadata?.projectKey;
        const waste =
          a.type === "waste_now" || a.type === "waste_day" ? wasteMeta(a.metadata) : null;
        return {
          id: a.id,
          at: a.createdAt.toISOString(),
          title: a.title,
          description: a.description,
          href: a.actionUrl,
          urgent: a.severity === ALERT_SEVERITY.URGENT,
          stall: stalledSessionOf(a.metadata) ?? undefined,
          about: alertSubjects(a.type, a.metadata),
          ...(waste ? { press: pressWords(waste.act) } : {}),
          ...(typeof project === "string" && project ? { projectKey: project } : {}),
        };
      })
  );
}

/**
 * Approvals and alerts, read once, for a reader outside the Inbox.
 *
 * Privacy follows the cards this replaced. A proposed action or an operator
 * alert can name a contact, so behind the PIN only COUNTS leave the server —
 * the same thing /approvals already shows on its lock screen.
 */
export async function loadNeedsYouExtras(userId: string): Promise<{
  approvals: NeedsYouApprovals;
  alerts: NeedsYouAlert[];
}> {
  const locked = await isPrivateZoneLocked(userId);
  const [pending, alerts] = await Promise.all([
    getPendingActions(userId).catch(() => []),
    loadNeedsYouAlerts(userId, locked).catch(() => []),
  ]);
  const checkins = pending.filter((a) => a.title.startsWith(CHECKIN_TITLE_PREFIX));
  const others = pending.filter((a) => !a.title.startsWith(CHECKIN_TITLE_PREFIX));

  return {
    approvals: {
      count: pending.length,
      locked,
      checkinNames: locked ? [] : checkins.map((a) => a.title.replace(CHECKIN_TITLE_PREFIX, "")),
      others: locked ? [] : others.map((a) => ({ id: a.id, title: a.title })),
    },
    alerts,
  };
}
