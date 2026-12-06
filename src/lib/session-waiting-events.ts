/**
 * A session that starts asking the person something is a hop in its run's
 * ledger: `blocked`, with why. Watch, the project card and Home read the
 * ledger, so they say "asking you" without each learning to read a screen.
 *
 * Pure: which tabs STARTED asking between two heartbeats. A tab that was
 * already asking is not reported again (one event per question, not one per
 * heartbeat), and waiting on its own background task ("ci") is not asking.
 */
import type { PaneRecord } from "@/db/schema/runtime-snapshots";

const asking = (p: Pick<PaneRecord, "waiting"> | undefined) =>
  p?.waiting && p.waiting !== "ci" ? p.waiting : null;

export function newlyAskingTabs(
  before: readonly PaneRecord[] | null | undefined,
  after: readonly PaneRecord[] | null | undefined,
): Array<{ tab: string; reason: string }> {
  const was = new Map((before ?? []).map((p) => [p.tab.toLowerCase(), asking(p)]));
  const out: Array<{ tab: string; reason: string }> = [];
  for (const pane of after ?? []) {
    const reason = asking(pane);
    if (pane.paneIndex !== 0 || !reason) continue;
    if (was.get(pane.tab.toLowerCase()) === reason) continue;
    out.push({ tab: pane.tab, reason });
  }
  return out;
}

/** The ledger's reason for a session that is asking. */
export const askingReason = (reason: string) => `agent-asking:${reason}`;
