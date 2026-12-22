/**
 * A session that ended: one alert on the bell (the Inbox counts it) and a
 * line the session list can show.
 *
 * Raised from the runner heartbeat, which is pushed the moment a session
 * ends, so the builder hears within a minute.
 */
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";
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
    const { created: raised } = await refreshOrInsertActiveAlert(
      {
        userId: input.userId,
        type: "session_ended_unexpectedly",
        severity: end.unexpected ? "urgent" : "warning",
        title: end.unexpected
          ? `${end.projectKey ?? end.tab} stopped before it finished`
          : `${end.projectKey ?? end.tab} ended`,
        description: `${reason} The worktree is kept. Resume continues the same task.`,
        actionUrl: `/terminal?tab=${encodeURIComponent(end.tab)}`,
        metadata: { tab: end.tab, why: end.why, at: end.at },
      },
      { renew: (prev) => prev?.tab !== end.tab || prev?.at !== end.at },
    );
    if (raised) created += 1;
  }
  return created;
}
