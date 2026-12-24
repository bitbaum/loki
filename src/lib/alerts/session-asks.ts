/**
 * A session has asked its person something and nobody answered (R39): one
 * message to their devices for each question, by mail when no device took it.
 * The Inbox line is the session itself (lib/inbox waitingSessionItems), so
 * nothing is stored here and nothing has to be cleared when it is answered.
 */
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import { mailSessionWaiting } from "@/lib/alerts/session-mail";
import { projectTitle } from "@/lib/project-display";
import { pushToUser } from "@/lib/push-fanout";
import { askingToTell } from "@/lib/session-waiting-events";

/** Which question was last told, per account and tab. */
const told = new Map<string, string>();
const TOLD_MAX = 2_000;

export async function tellSessionAsks(input: {
  userId: string;
  panes: readonly PaneRecord[];
  /** The heartbeat before this one: what it already said is not said again,
   *  also after Loki itself restarted. */
  before: { panes: readonly PaneRecord[] | null; observedAt: Date | null } | null;
  observedAt: Date;
}): Promise<void> {
  const earlier = new Set(
    input.before?.observedAt
      ? askingToTell(input.before.panes ?? [], input.before.observedAt.getTime()).map(
          (a) => `${a.tab.toLowerCase()} ${a.since}`,
        )
      : [],
  );
  for (const ask of askingToTell(input.panes, input.observedAt.getTime())) {
    const key = `${input.userId}:${ask.tab.toLowerCase()}`;
    const known =
      told.get(key) === ask.since || earlier.has(`${ask.tab.toLowerCase()} ${ask.since}`);
    if (told.size >= TOLD_MAX) told.clear();
    told.set(key, ask.since);
    if (known) continue;
    const title = `${projectTitle({ name: ask.tab })} waits for your answer`;
    const url = `/terminal?tab=${encodeURIComponent(ask.tab)}`;
    const pushed = await pushToUser(input.userId, {
      title,
      body: ask.line,
      url,
      tag: `session-asks:${ask.tab}`,
    });
    if (pushed.sent === 0)
      await mailSessionWaiting(input.userId, { title, line: ask.line }, url).catch(() => undefined);
  }
}
