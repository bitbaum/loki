/**
 * Why a run has not started, in one place (R140.5).
 *
 * The queue knew: the runner says why it holds a start (lib/execution-status
 * LaneHold), the heartbeat says whether a computer is there, the project's
 * open run says who is ahead. The page said "queued, no computer has started
 * it" for all of them. This turns those facts into a code, a sentence and,
 * once a start is five minutes late, an error. It invents nothing: a fact
 * that is not known is not in the sentence.
 */
import { builderSlotWaitLine, parseLaneHold, type LaneHold } from "@/lib/execution-status";

/** A start later than this is a problem to show, not a wait to sit out. */
export const START_LATE_MS = 5 * 60_000;

export type QueueWaitCode =
  | "lanes_full"
  | "swap_high"
  | "mem_low"
  | "disk_low"
  | "heavy_lock"
  | "offline"
  /** The project's earlier run is still open. */
  | "behind_run"
  /** Another session on the builder has not finished closing. */
  | "closing"
  /** The session this goes to is in the middle of a turn. */
  | "session_busy"
  /** A computer is there and has not taken it yet. */
  | "not_picked_up"
  /** A computer has it and is opening the session. */
  | "starting"
  /** A computer took it and no session opened. */
  | "no_lane";

const HOLD_CODE: Record<LaneHold["reason"], QueueWaitCode> = {
  "working-full": "lanes_full",
  "live-full": "lanes_full",
  "low-memory": "mem_low",
  "swap-full": "swap_high",
  "low-disk": "disk_low",
  stuck: "closing",
  "census-failed": "not_picked_up",
};

export type QueueWait = {
  code: QueueWaitCode;
  /** One sentence for the person waiting. */
  line: string;
  /** 1 = next. Null when there is no line to stand in. */
  position: number | null;
  /** Late: show it as an error. */
  late: boolean;
  waitedMs: number;
};

export type QueueFacts = {
  now: number;
  createdAt: number;
  claimedAt: number | null;
  executedAt: number | null;
  /** The prompt reached the agent. */
  delivered: boolean;
  /** payload.heldFor / heldLane / heldReason, as the runner's refusal left them. */
  heldFor?: unknown;
  heldLane?: unknown;
  heldReason?: unknown;
  /** The builder it is for is connected. */
  connected: boolean;
  /** Its session is in the builder's last report; null when there is none. */
  laneOpen: boolean | null;
  /** Its session is waiting for the builder's heavy-step lock. */
  waitsForHeavyLock?: boolean;
  /** Why the project's earlier run holds it back, when one does. */
  behind?: string | null;
  position: number | null;
};

function minutes(ms: number): string {
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}

/** Null when nothing is being waited for. */
export function queueWait(facts: QueueFacts): QueueWait | null {
  const at = (code: QueueWaitCode, line: string, since: number, canBeLate = true): QueueWait => {
    const waitedMs = Math.max(0, facts.now - since);
    return { code, line, position: null, late: canBeLate && waitedMs >= START_LATE_MS, waitedMs };
  };

  if (facts.delivered || facts.laneOpen === true) {
    return facts.waitsForHeavyLock
      ? at(
          "heavy_lock",
          "Its session is open and waits its turn for the one heavy step the builder runs at a time.",
          facts.createdAt,
          false,
        )
      : null;
  }

  const taken = facts.executedAt ?? facts.claimedAt;
  if (taken !== null) {
    const wait = at("starting", "A computer has it and is opening the session.", taken);
    // "Executed" and no report either way is a runner this page cannot see.
    if (facts.executedAt !== null && facts.laneOpen === null) return null;
    if (!wait.late) return facts.executedAt === null ? wait : null;
    return {
      ...wait,
      code: "no_lane",
      line: `A computer took this ${minutes(wait.waitedMs)} ago and no session opened. Stop it and start it again.`,
    };
  }

  const wait = unclaimed(facts, at);
  if (!wait.late) return { ...wait, position: facts.position };
  return {
    ...wait,
    position: facts.position,
    line: `Not started after ${minutes(wait.waitedMs)}. ${wait.line}`,
  };
}

function unclaimed(
  facts: QueueFacts,
  at: (code: QueueWaitCode, line: string, since: number, canBeLate?: boolean) => QueueWait,
): QueueWait {
  if (!facts.connected) {
    return at(
      "offline",
      "The computer it is for is offline. It starts when that is back.",
      facts.createdAt,
    );
  }
  // The project's own earlier work is a queue doing its job, however long.
  if (facts.behind) return at("behind_run", facts.behind, facts.createdAt, false);
  if (facts.heldFor === "next-idle") {
    return at(
      "session_busy",
      "The session is mid-task. This goes in at its next idle point.",
      facts.createdAt,
      false,
    );
  }
  const hold = parseLaneHold(facts.heldLane);
  if (hold || facts.heldFor === "builder-full") {
    return at(
      hold ? HOLD_CODE[hold.reason] : "lanes_full",
      builderSlotWaitLine(hold ?? facts.heldReason),
      facts.createdAt,
    );
  }
  return at(
    "not_picked_up",
    "The computer is connected and has not picked it up yet.",
    facts.createdAt,
  );
}

/** Fewer than this say nothing about the next one. */
const WAITS_NEEDED = 3;

/**
 * When a held start may get its place, from how long the last held ones
 * waited in all: the middle one. Null when too few have waited to say.
 */
export function waitEstimate(lastWaitsMs: readonly number[], waitedMs: number): string | null {
  if (lastWaitsMs.length < WAITS_NEEDED) return null;
  const sorted = [...lastWaitsMs].sort((a, b) => a - b);
  const usual = sorted[Math.floor(sorted.length / 2)]!;
  if (waitedMs >= usual) return `It has waited longer than the usual ${minutes(usual)}.`;
  return `Going by the last ones, it starts in about ${minutes(usual - waitedMs)}.`;
}

/** "Next in line" / "3rd in line": said beside the reason. */
export function placeInLine(position: number | null): string | null {
  if (position === null || position < 1) return null;
  if (position === 1) return "Next in line";
  const tens = position % 100;
  const suffix =
    tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][position % 10] ?? "th");
  return `${position}${suffix} in line`;
}

/**
 * Why each held start waits now. A computer tries the first in line again and
 * again and writes down why it still waits; the ones behind keep what was true
 * hours ago ("6.5 GB free" while 11 GB were free, 26 Dec 2026). So on each
 * computer they all wait for what the first one waits for. Oldest first.
 */
export function heldReasons<T extends { payload: unknown }>(held: readonly T[]): Map<T, unknown> {
  const first = new Map<unknown, unknown>();
  const out = new Map<T, unknown>();
  for (const row of held) {
    const p = (row.payload ?? {}) as Record<string, unknown>;
    // A start held for a reason of its own (no place report) keeps it.
    if (!p.heldLane) continue;
    const channel = p.channel ?? null;
    if (!first.has(channel)) first.set(channel, p.heldLane);
    out.set(row, first.get(channel));
  }
  return out;
}
