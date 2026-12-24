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

/** How often the runner looks whether a session began to ask (R39). */
export const ASKING_LOOK_MS = 10_000;
/** Asked this long and not answered: the person is not in front of it, and is told. */
export const ASKING_TELL_MS = 45_000;

/**
 * The runner's watch on its own sessions' questions. A heartbeat comes every
 * five minutes, so a question could stand that long before anyone heard of it;
 * this asks for one at once when a session begins to ask (seen in two looks,
 * so a screen being redrawn is not a question), once more when nobody answered
 * it for ASKING_TELL_MS, and when it was answered.
 */
export function createAskingWatch(push: () => void) {
  type Seen = { reason: string; since: number; looks: number; told: boolean };
  let seen = new Map<string, Seen>();
  return {
    look(asking: ReadonlyArray<{ tab: string; reason: string | null }>, now: number): void {
      const next = new Map<string, Seen>();
      let due = false;
      for (const { tab, reason } of asking) {
        if (!reason || reason === "ci") continue;
        const was = seen.get(tab.toLowerCase());
        const is: Seen =
          was?.reason === reason
            ? { ...was, looks: was.looks + 1 }
            : { reason, since: now, looks: 1, told: false };
        if (is.looks === 2) due = true;
        if (!is.told && now - is.since >= ASKING_TELL_MS) {
          is.told = true;
          due = true;
        }
        next.set(tab.toLowerCase(), is);
      }
      // Answered: it leaves the Inbox now, not at the next heartbeat.
      for (const [tab, was] of seen) if (was.looks >= 2 && !next.has(tab)) due = true;
      seen = next;
      if (due) push();
    },
    /** Since when it asks for this reason, epoch ms; null when not seen yet. */
    since(tab: string, reason: string): number | null {
      const is = seen.get(tab.toLowerCase());
      return is?.reason === reason ? is.since : null;
    },
  };
}

/** Reasons a person is told about from here. A used-up limit is told by its tool. */
const TOLD: Record<string, string> = {
  permission: "It asks for your permission to go on.",
  question: "It asked you a question and waits for the answer.",
  dialog: "It shows a choice it cannot go past alone.",
  sign_in: "It waits for a sign-in.",
};

/** The sessions whose question has stood long enough to tell their person. */
export function askingToTell(
  panes: readonly PaneRecord[],
  observedAt: number,
): Array<{ tab: string; since: string; line: string }> {
  return panes.flatMap((p) => {
    const line = p.waiting ? TOLD[p.waiting] : undefined;
    if (p.paneIndex !== 0 || !line || !p.waitingSince) return [];
    if (observedAt - Date.parse(p.waitingSince) < ASKING_TELL_MS) return [];
    return [{ tab: p.tab, since: p.waitingSince, line }];
  });
}
