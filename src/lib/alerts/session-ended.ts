/**
 * A session that ended: one alert on the bell (the Inbox counts it) and a
 * line the session list can show.
 *
 * Raised from the runner heartbeat, which is pushed the moment a session
 * ends, so the builder hears within a minute.
 */
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";
import { pushToUser } from "@/lib/push-fanout";
import { endsToAnnounce, sessionEndReason, type SessionEnd } from "@/lib/session-end";

export async function alertUnexpectedSessionEnds(input: {
  userId: string;
  ends: readonly SessionEnd[];
  liveTabs: readonly string[];
  now?: number;
}): Promise<number> {
  const now = input.now ?? Date.now();
  const due = endsToAnnounce(input.ends, input.liveTabs, now);
  let created = 0;
  for (const end of due) {
    const reason = sessionEndReason(end);
    const name = end.projectKey ?? end.tab;
    const title = end.resumedAt
      ? end.handedTo
        ? `${name} went on with ${end.handedTo}`
        : `${name} stopped and was resumed`
      : end.unexpected
        ? `${name} stopped before it finished`
        : `${name} ended`;
    const actionUrl = `/terminal?tab=${encodeURIComponent(end.tab)}`;
    const { created: raised } = await refreshOrInsertActiveAlert(
      {
        userId: input.userId,
        type: "session_ended_unexpectedly",
        severity: end.unexpected && !end.resumedAt ? "urgent" : "warning",
        title,
        description: end.resumedAt
          ? reason
          : `${reason} The worktree is kept. Resume continues the same task.`,
        actionUrl,
        metadata: { tab: end.tab, why: end.why, at: end.at },
      },
      { renew: (prev) => prev?.tab !== end.tab || prev?.at !== end.at },
    );
    if (raised) {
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
