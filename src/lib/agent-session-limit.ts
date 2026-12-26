/**
 * How many agent sessions the cloud builder keeps open at once.
 *
 * On 2026-11-11 the box had 27 agent CLIs open, each holding about 0.4 GB,
 * beside 21 live sites on 16 GB. Memory ran out and every site went down.
 * Nothing limited agent sessions; only plain shells had a cap
 * (SHELL_MAX_OPEN). The runner makes room by parking a quiet session, or holds
 * the next start in line. The server refuses nothing here: its count can be
 * one heartbeat old, and what it refused was queued nowhere.
 *
 * Only the cloud builder: a person's own computer is theirs to fill.
 */
import { isPersonTab } from "@/lib/home-terminal";
import type { LaneHold } from "@/lib/execution-status";

/**
 * Five sessions. Eight was sized at 0.4 GB a session; a sealed session
 * (gVisor) measures about 1 GiB (2026-11-12: the builder held 6.3 to 8.3 GiB
 * with seven or eight open, the box had 0.6 GiB left and the kernel had
 * stopped 37 processes for memory, live sites and the gateway among them).
 * The box is 15 GiB; sites, databases and one deploy build need about 9 of it.
 * LOKI_AGENT_MAX_OPEN raises it where there is room.
 */
export const AGENT_MAX_OPEN_DEFAULT = 5;

/** LOKI_AGENT_MAX_OPEN on the runner or the server, else the default. */
export function agentMaxOpen(env: Record<string, string | undefined> = process.env): number {
  const n = Number.parseInt(env.LOKI_AGENT_MAX_OPEN ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : AGENT_MAX_OPEN_DEFAULT;
}

/**
 * A session quiet this long, with no command of its own going, is open and
 * not at work. It keeps its files and its screen and takes no place: on
 * 26 Dec 2026 two finished sessions with changes in their folders could not be
 * parked and held both places, and four starts waited six hours. What such a
 * session uses is the memory guard's to weigh (lane-admission).
 */
export const QUIET_FREES_PLACE_MS = 10 * 60_000;

/** The sessions that are open and not at work. Pure. */
export function quietSessions(
  now: number,
  sessions: ReadonlyArray<{ tab: string; lastActivityAt?: number; atWork: boolean }>,
): string[] {
  return sessions
    .filter(
      (s) =>
        !s.atWork &&
        typeof s.lastActivityAt === "number" &&
        now - s.lastActivityAt >= QUIET_FREES_PLACE_MS,
    )
    .map((s) => s.tab);
}

/** Open agent sessions among a runner's open tabs (shells have their own cap). */
export function openAgentCount(openTabs: readonly string[]): number {
  return openTabs.filter((tab) => !isPersonTab(tab)).length;
}

/**
 * Why a new session is refused, or null when there is room. Re-opening a tab
 * that is already open adds nothing and is never refused.
 */
export function agentLimitRefusal(input: {
  channel: string | null | undefined;
  tab: string;
  openTabs: readonly string[];
  /** Those of them that are not at work (quietSessions). */
  quiet?: readonly string[];
  max?: number;
}): string | null {
  if (input.channel !== "cloud") return null;
  const tab = input.tab.toLowerCase();
  if (input.openTabs.some((open) => open.toLowerCase() === tab)) return null;
  const max = input.max ?? agentMaxOpen();
  const quiet = new Set((input.quiet ?? []).map((t) => t.toLowerCase()));
  const atWork = input.openTabs.filter((open) => !quiet.has(open.toLowerCase()));
  // Quiet ones take no place, up to what the machine was measured to hold.
  if (
    openAgentCount(atWork) < max &&
    openAgentCount(input.openTabs) < Math.max(max, AGENT_MAX_OPEN_DEFAULT)
  )
    return null;
  // Classified as `builder-full` by lib/execution-status: the work is held
  // in the queue and starts when a place frees. Nobody is asked to close
  // anything — Loki parks an idle session itself (sessionToPark).
  return `${max} agent sessions are already open on the cloud builder, which is as many as it runs at once, and all of them are working. This starts when one of them finishes.`;
}

/** The refusal with its reason as a code, so the queue holds the work without
 *  reading the sentence (R85, finding 4). */
export class BuilderFullError extends Error {
  readonly hold: LaneHold = {
    reason: "live-full",
    detail: `${agentMaxOpen()} of ${agentMaxOpen()} running`,
  };
}

/** A session quiet for this long may be parked to make room for new work. */
export const PARK_MIN_IDLE_MS = 3 * 60_000;

/**
 * The session Loki parks when the builder is full: the one that has been
 * quiet longest, if any has been quiet long enough. Parking ends the PTY
 * only; the conversation and its work folder stay, and the session resumes
 * in place from the Terminal or the next prompt for it.
 *
 * Never a shell, never one still printing, never one that is asking a person
 * something (its question would be lost), and never one the builder says must
 * stay (`busy`, lib/session-keep): waiting for or holding the heavy-step
 * lock, or holding uncommitted or unpushed work in its own folder.
 */
export function sessionToPark(input: {
  now: number;
  sessions: ReadonlyArray<{
    tab: string;
    lastActivityAt?: number;
    waiting?: boolean;
    busy?: boolean;
  }>;
  minIdleMs?: number;
}): string | null {
  const minIdle = input.minIdleMs ?? PARK_MIN_IDLE_MS;
  return (
    input.sessions
      .filter(
        (s) =>
          !isPersonTab(s.tab) &&
          !s.waiting &&
          !s.busy &&
          typeof s.lastActivityAt === "number" &&
          input.now - s.lastActivityAt >= minIdle,
      )
      .sort((a, b) => a.lastActivityAt! - b.lastActivityAt!)[0]?.tab ?? null
  );
}
