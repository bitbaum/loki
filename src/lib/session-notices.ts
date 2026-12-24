/**
 * What a running session's owner is told without looking (R92, R137.1): it
 * went quiet in the middle of its work, or Loki is about to stop it because
 * the machine ran out of memory. Pure; lib/alerts/session-notices sends them.
 */
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import { isStopNotice, warnedLaneSentence, type WarnedLane } from "@/lib/agent-execution/box-watch";
import { stallAfterMs } from "@/lib/session-activity";
import { healCheckDidNotRun, healCheckWords, type HealCheck } from "@/lib/heal-check";
import type { StalledSession } from "@/lib/session-stall";
import { projectTitle } from "@/lib/project-display";
import { spokenSessionName } from "@/lib/session-list-display";

/** A stop comes a minute after its notice; later the notice says nothing. */
const NOTICE_FRESH_MS = 3 * 60_000;

const HEAL_CHECK_FRESH_MS = 30 * 60_000;

export type SessionNotice = {
  /** Empty when it is about the machine and not one session. */
  tab: string;
  /** What makes this one episode: the same one is told once. */
  episode: string;
  title: string;
  line: string;
  /** The quiet session itself, for Nudge and Cancel in the alert (R39). */
  stall?: StalledSession;
};

/** A deploy after which sessions no longer come back is told once. */
export function healCheckNotice(check: HealCheck | null | undefined, now: number): SessionNotice[] {
  if (
    !check ||
    check.ok ||
    healCheckDidNotRun(check) ||
    now - Date.parse(check.at) > HEAL_CHECK_FRESH_MS
  )
    return [];
  return [
    {
      tab: "",
      episode: `heal-check:${check.at}`,
      title: "Stopped sessions may not come back by themselves",
      line: `${healCheckWords(check)}. Loki tried it with a session of its own after an update.`,
    },
  ];
}

function memoryTitle(w: WarnedLane): string | null {
  const project = projectTitle({ name: w.tab });
  const command = w.command ?? "a command";
  if (w.why === "command-stopped") return `${project}: ${command} was stopped for memory`;
  if (w.why === "command-near-limit") return `${project}: ${command} may be stopped for memory`;
  return isStopNotice(w.why) ? `${project} is about to be stopped for memory` : null;
}

export function stopNotices(warned: readonly WarnedLane[], now: number): SessionNotice[] {
  return warned
    .filter((w) => memoryTitle(w) && now - Date.parse(w.at) < NOTICE_FRESH_MS)
    .map((w) => ({
      tab: w.tab,
      episode: `memory:${w.at}`,
      title: memoryTitle(w)!,
      line: warnedLaneSentence(w),
    }));
}

/**
 * Whether any open session has printed nothing for so long that it may have
 * stalled. Cheap, so the session list is only read when one has.
 */
export function anyQuietPane(panes: readonly PaneRecord[], now: number): boolean {
  return panes.some(
    (p) =>
      Boolean(p.agentCli) &&
      !p.waiting &&
      !p.heavyLockSince &&
      !p.heavyLockWaitSince &&
      Boolean(p.lastOutputAt) &&
      now - Date.parse(p.lastOutputAt!) >= stallAfterMs(),
  );
}

export function stallNotice(
  session: {
    tab: string | null;
    projectKey: string;
    machine?: string;
    title: string | null;
    activity?: { stalled: boolean; lastActivityAt: number | null } | null;
  },
  now: number,
): SessionNotice | null {
  const quietSince = session.activity?.lastActivityAt;
  if (!session.tab || !session.activity?.stalled || !quietSince) return null;
  const minutes = Math.floor((now - quietSince) / 60_000);
  return {
    tab: session.tab,
    ...(session.machine === "cloud" || session.machine === "local"
      ? { stall: { tab: session.tab, channel: session.machine } }
      : {}),
    episode: `stall:${new Date(quietSince).toISOString()}`,
    title: `${spokenSessionName(session.projectKey, session.title)} has gone quiet`,
    line: `Nothing has happened for ${minutes} minutes, though the work is not finished.`,
  };
}
