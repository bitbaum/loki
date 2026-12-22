/**
 * A session that was working and ended without finishing: one alert on the
 * bell (the Inbox counts it) and a line the session list can show.
 *
 * Raised from the runner heartbeat, which is pushed the moment a session
 * ends, so the builder hears within a minute.
 */
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";
import { unexpectedEnds, sessionEndReason, type SessionEnd } from "@/lib/session-end";

export const SESSION_ENDED_ALERT = "session_ended_unexpectedly";

export async function alertUnexpectedSessionEnds(input: {
  userId: string;
  ends: readonly SessionEnd[];
  liveTabs: readonly string[];
  now?: number;
}): Promise<number> {
  const now = input.now ?? Date.now();
  const due = unexpectedEnds(input.ends, input.liveTabs, now);
  let created = 0;
  for (const end of due) {
    const reason = sessionEndReason(end);
    const { created: raised } = await refreshOrInsertActiveAlert(
      {
        userId: input.userId,
        type: "session_ended_unexpectedly",
        severity: "urgent",
        title: `${end.projectKey ?? end.tab} stopped before it finished`,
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
