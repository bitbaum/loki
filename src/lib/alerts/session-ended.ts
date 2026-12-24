/**
 * A session that ended: one alert on the bell (the Inbox counts it) and a
 * line the session list can show.
 *
 * Raised from the runner heartbeat, which is pushed the moment a session
 * ends, so the builder hears within a minute.
 */
import {
  dismissAlertsById,
  listRecentAlertsOfType,
  refreshOrInsertActiveAlert,
} from "@/db/queries/alerts";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { pushToUser } from "@/lib/push-fanout";
import {
  endsToAnnounce,
  endsToldAlready,
  SESSION_END_LISTED_MS,
  sessionEndReason,
  type SessionEnd,
} from "@/lib/session-end";
import { spokenSessionName } from "@/lib/session-list-display";

const ALERT_TYPE = "session_ended_unexpectedly";

/** What the bell and the phone say about one end. */
export function sessionEndTitle(
  end: Pick<SessionEnd, "tab" | "projectKey" | "task" | "resumedAt" | "handedTo" | "unexpected">,
): string {
  const name = spokenSessionName(end.projectKey ?? end.tab, end.task);
  if (end.resumedAt)
    return end.handedTo
      ? `${name} went on with ${end.handedTo}`
      : `${name} stopped and was resumed`;
  return end.unexpected ? `${name} stopped before it finished` : `${name} ended`;
}

export async function alertUnexpectedSessionEnds(input: {
  userId: string;
  ends: readonly SessionEnd[];
  liveTabs: readonly string[];
  now?: number;
}): Promise<number> {
  const now = input.now ?? Date.now();
  const due = endsToAnnounce(input.ends, input.liveTabs, now);
  const told = await listRecentAlertsOfType(
    input.userId,
    ALERT_TYPE,
    new Date(now - SESSION_END_LISTED_MS),
  );
  // Open again because the person resumed it: nothing left to say.
  const live = new Set(input.liveTabs.map((t) => t.toLowerCase()));
  const tabsDue = new Set(due.map((e) => e.tab.toLowerCase()));
  const over = told.filter((a) => {
    const tab = typeof a.metadata?.tab === "string" ? a.metadata.tab.toLowerCase() : "";
    return !a.dismissed && live.has(tab) && !tabsDue.has(tab);
  });
  await dismissAlertsById(
    input.userId,
    over.map((a) => a.id),
  );
  // One the person put away stays away: every heartbeat repeats the same ends.
  const putAway = endsToldAlready(
    due,
    told.filter((a) => a.dismissed).map((a) => a.metadata),
  );
  const open = due.filter((end) => !putAway.has(end));
  if (open.length === 0) return 0;
  const timeZone = getActiveTimezone(await getUserPreferences(input.userId).catch(() => null));
  let created = 0;
  for (const end of open) {
    const reason = sessionEndReason(end, now, timeZone);
    const title = sessionEndTitle(end);
    const actionUrl = `/terminal?tab=${encodeURIComponent(end.tab)}`;
    let renewed = false;
    const { created: raised } = await refreshOrInsertActiveAlert(
      {
        userId: input.userId,
        type: ALERT_TYPE,
        severity: end.unexpected && !end.resumedAt ? "urgent" : "warning",
        title,
        description: end.resumedAt
          ? reason
          : `${reason} The worktree is kept. Resume continues the same task.`,
        actionUrl,
        metadata: { tab: end.tab, why: end.why, at: end.at },
      },
      { renew: (prev) => (renewed = prev?.tab !== end.tab || prev?.at !== end.at) },
    );
    if (raised || renewed) {
      created += 1;
      // The phone, once per stop, when the person asked for notifications.
      if (end.unexpected) {
        await pushToUser(input.userId, {
          title,
          body: reason,
          url: actionUrl,
          tag: `session-ended:${end.tab}`,
        });
      }
    }
  }
  return created;
}
