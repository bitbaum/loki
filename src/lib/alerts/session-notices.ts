/** A running session that needs a look: one alert, and one push per episode. */
import {
  dismissAlertsById,
  getActiveAlerts,
  refreshOrInsertActiveAlert,
} from "@/db/queries/alerts";
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import type { WarnedLane } from "@/lib/agent-execution/box-watch";
import { mailSessionWaiting } from "@/lib/alerts/session-mail";
import { pushToUser } from "@/lib/push-fanout";
import { loadSessionIndex } from "@/lib/session-index-load";
import {
  STALL_ACTS,
  STALL_LABEL,
  stalledSessionOf,
  type StalledSession,
} from "@/lib/session-stall";
import type { HealCheck } from "@/lib/heal-check";
import {
  anyQuietPane,
  healCheckNotice,
  stallNotice,
  stopNotices,
  type SessionNotice,
} from "@/lib/session-notices";

/** Asked at most this often per account, so a stall is told within a minute. */
const STALL_LOOK_MS = 45_000;
const lastLook = new Map<string, number>();

async function tell(userId: string, notice: SessionNotice): Promise<void> {
  const url = notice.tab ? `/terminal?tab=${encodeURIComponent(notice.tab)}` : "/compute";
  let renewed = false;
  const { created } = await refreshOrInsertActiveAlert(
    {
      userId,
      type: "session_needs_a_look",
      severity: "warning",
      title: notice.title,
      description: notice.line,
      actionUrl: url,
      metadata: {
        tab: notice.tab,
        episode: notice.episode,
        ...(notice.stall ? { stall: notice.stall } : {}),
      },
    },
    { renew: (prev) => (renewed = prev?.episode !== notice.episode) },
  );
  if (!created && !renewed) return;
  const pushed = await pushToUser(userId, {
    title: notice.title,
    body: notice.line,
    url,
    tag: `session-look:${notice.tab}`,
    ...(notice.stall
      ? {
          stall: notice.stall,
          actions: STALL_ACTS.map((act) => ({ action: act, title: STALL_LABEL[act] })),
        }
      : {}),
  });
  // No device took it: one mail, at most once a day whatever happens.
  if (pushed.sent === 0) await mailSessionWaiting(userId, notice, url).catch(() => undefined);
}

const isStalledIn = (stall: StalledSession, s: { tab: string | null; machine: string }) =>
  s.tab?.toLowerCase() === stall.tab.toLowerCase() && s.machine === stall.channel;

async function openStallAlerts(userId: string) {
  return (await getActiveAlerts(userId)).flatMap((a) => {
    const stall = a.type === "session_needs_a_look" ? stalledSessionOf(a.metadata) : null;
    return stall ? [{ id: a.id, stall }] : [];
  });
}

/** Its person dealt with it: the alert goes, wherever that was. */
export async function settleStall(userId: string, session: StalledSession): Promise<void> {
  const mine = (await openStallAlerts(userId)).filter((a) =>
    isStalledIn(session, { tab: a.stall.tab, machine: a.stall.channel }),
  );
  await dismissAlertsById(
    userId,
    mine.map((a) => a.id),
  );
}

export async function alertSessionNotices(input: {
  userId: string;
  warned: readonly WarnedLane[];
  panes: readonly PaneRecord[];
  healCheck?: HealCheck | null;
  now?: number;
}): Promise<void> {
  const now = input.now ?? Date.now();
  for (const n of [...stopNotices(input.warned, now), ...healCheckNotice(input.healCheck, now)])
    await tell(input.userId, n);
  if (now - (lastLook.get(input.userId) ?? 0) < STALL_LOOK_MS) return;
  lastLook.set(input.userId, now);
  const told = await openStallAlerts(input.userId);
  if (!told.length && !anyQuietPane(input.panes, now)) return;
  const sessions = await loadSessionIndex(input.userId);
  for (const session of sessions) {
    const n = stallNotice(session, now);
    if (n) await tell(input.userId, n);
  }
  // One that works again, or has ended, needs no look any more.
  const over = told.filter(
    (a) => !sessions.some((s) => s.activity?.stalled && isStalledIn(a.stall, s)),
  );
  await dismissAlertsById(
    input.userId,
    over.map((a) => a.id),
  );
}
