/** A running session that needs a look: one alert, and one push per episode. */
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import type { WarnedLane } from "@/lib/agent-execution/box-watch";
import { pushToUser } from "@/lib/push-fanout";
import { loadSessionIndex } from "@/lib/session-index-load";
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
      metadata: { tab: notice.tab, episode: notice.episode },
    },
    { renew: (prev) => (renewed = prev?.episode !== notice.episode) },
  );
  if (!created && !renewed) return;
  await pushToUser(userId, {
    title: notice.title,
    body: notice.line,
    url,
    tag: `session-look:${notice.tab}`,
  });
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
  if (!anyQuietPane(input.panes, now)) return;
  if (now - (lastLook.get(input.userId) ?? 0) < STALL_LOOK_MS) return;
  lastLook.set(input.userId, now);
  for (const session of await loadSessionIndex(input.userId)) {
    const n = stallNotice(session, now);
    if (n) await tell(input.userId, n);
  }
}
