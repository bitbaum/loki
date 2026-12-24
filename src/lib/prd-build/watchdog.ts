/**
 * The watchdog for a handed-over PRD (redesign PRD 0A.2, item R0.5).
 *
 * A run that goes quiet is closed after half an hour and the next task
 * starts (lib/run-progress). That is right for a queue of separate tasks and
 * wrong for a build someone left running: the build stops and nobody is
 * there. For a PRD build the answer to "it stopped" is "resume it".
 *
 * This file is the decision only: what happened to the session, and what to
 * do next. It reads no clock, no database and no process; the caller passes
 * what it observed and carries out the action. The same input gives the same
 * answer, so every case in 0A.2 is a test.
 *
 * It does not choose the AI tool. When an item has used its retries the
 * watchdog asks for a new choice (auto mode, PRD 7.10) and is told which
 * choices are possible; a tool or model reported out is never among them.
 */
import { formatDurationMinutes } from "@/lib/dates";
import { aiToolName } from "./tool-name";

/** No progress for this long, while not waiting on a question, is idle. */
export const WATCHDOG_IDLE_MS = 10 * 60_000;
/** The same check failing this many times in a row is stuck. */
export const WATCHDOG_SAME_FAILURE_LIMIT = 3;
/** No new commit for this long is stuck (proposal, PRD 0A.2). */
export const WATCHDOG_NO_COMMIT_MS = 60 * 60_000;
/** Resumes per item inside the window before the choice is made again. */
export const WATCHDOG_MAX_RETRIES = 3;
export const WATCHDOG_RETRY_WINDOW_MS = 6 * 60 * 60_000;
/** Wait before the first, second and third resume. */
export const WATCHDOG_BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000] as const;
/** With nothing usable and no known reset, look again this often. */
export const WATCHDOG_RECHECK_MS = 30 * 60_000;

export type StallKind = "stopped" | "crashed" | "idle" | "stuck";

export type SessionObservation = {
  /** The agent's process is running. */
  processAlive: boolean;
  /** The terminal and the runner that hold it are reachable. */
  runnerAlive: boolean;
  /** The session wrote its exit contract (the handoff with status ready). */
  exitContractWritten: boolean;
  /** It is waiting for an answer to a question it asked. */
  waitingOnQuestion: boolean;
  /** Last working beat, epoch ms; null when the runner never reported one. */
  lastProgressAt: number | null;
  /** Last new commit on the item's branch, epoch ms; null when none yet. */
  lastCommitAt: number | null;
  /** When work on the item started, epoch ms. */
  startedAt: number;
  /** The failing check repeated at the end of the run, and how many times. */
  repeatedFailure: { check: string; times: number } | null;
};

export type Stall = { kind: StallKind; cause: string };

const minutes = (ms: number) => Math.round(ms / 60_000);

/**
 * What is wrong with the session, or null when nothing is. Unknown is not a
 * stall: a session with no beat at all is not called idle.
 */
export function detectStall(o: SessionObservation, now: number): Stall | null {
  if (!o.runnerAlive) {
    return { kind: "crashed", cause: "The terminal or its runner is gone." };
  }
  if (!o.processAlive) {
    if (o.exitContractWritten) return null;
    return { kind: "stopped", cause: "The AI tool exited without writing its handoff." };
  }
  if (o.repeatedFailure && o.repeatedFailure.times >= WATCHDOG_SAME_FAILURE_LIMIT) {
    return {
      kind: "stuck",
      cause: `The check "${o.repeatedFailure.check}" failed ${o.repeatedFailure.times} times in a row.`,
    };
  }
  if (o.waitingOnQuestion) return null;
  if (o.lastProgressAt !== null && now - o.lastProgressAt >= WATCHDOG_IDLE_MS) {
    return {
      kind: "idle",
      cause: `No work printed for ${minutes(now - o.lastProgressAt)} minutes.`,
    };
  }
  const since = o.lastCommitAt ?? o.startedAt;
  if (now - since >= WATCHDOG_NO_COMMIT_MS) {
    return { kind: "stuck", cause: `No new commit for ${minutes(now - since)} minutes.` };
  }
  return null;
}

/** One (AI tool, model, effort) on one machine, as auto mode offers it. */
export type WatchdogChoice = {
  aiTool: string;
  model: string | null;
  effort: string | null;
  /** The machine's own name: a hostname or "Loki Cloud". */
  machine: string;
};

export type WatchdogAlternative = WatchdogChoice & {
  /** Out of quota, not signed in, or the machine fails its gate. */
  usable: boolean;
  /** When it becomes usable again, epoch ms; null when not known. */
  usableAt: number | null;
};

export type WatchdogInput = {
  itemId: string;
  /** The step the handoff names, when it names one. */
  step: string | null;
  stall: Stall;
  current: WatchdogChoice;
  /** Times this item was resumed, epoch ms each. */
  resumes: number[];
  /**
   * Every other allowed choice, best first, as auto mode ranked them. The
   * watchdog does not rank: it takes the first usable one.
   */
  alternatives: WatchdogAlternative[];
  /** Whether the current choice itself is still usable (not out). */
  currentUsable: boolean;
  now: number;
};

export type WatchdogAction =
  | {
      type: "resume";
      /** Start no earlier than this, epoch ms. */
      at: number;
      attempt: number;
      on: WatchdogChoice;
      prompt: string;
      activity: string;
    }
  | {
      type: "switch";
      at: number;
      from: WatchdogChoice;
      to: WatchdogChoice;
      /** Same AI tool and model, another machine. */
      movedMachine: boolean;
      prompt: string;
      activity: string;
    }
  | {
      type: "tell-owner";
      /** When Loki looks again by itself, epoch ms. It does not wait for a reply. */
      retryAt: number;
      /** Whether that time is a known reset or only the next look. */
      retryIsKnownReset: boolean;
      message: string;
      activity: string;
    };

const label = (c: WatchdogChoice) =>
  [aiToolName(c.aiTool), c.model, c.effort].filter(Boolean).join(" · ") + ` on ${c.machine}`;

/**
 * What a resumed session is told: which item, which step, and what failed
 * (PRD 0A.2 step 2). The context packet is added by the caller; this is the
 * part only the watchdog knows.
 */
export function resumePrompt(input: Pick<WatchdogInput, "itemId" | "step" | "stall">): string {
  return [
    `You are resuming item ${input.itemId} of a PRD build.`,
    input.step ? `The handoff says the step was: ${input.step}.` : "The handoff names no step.",
    `Why it is being resumed: ${input.stall.cause}`,
    "Read the handoff and the item's last commits before you change anything. Continue from there; do not start the item again.",
  ].join("\n");
}

/** Resumes of this item that still count against the limit. */
export function recentResumes(resumes: number[], now: number): number[] {
  return resumes.filter((at) => now - at < WATCHDOG_RETRY_WINDOW_MS);
}

export function decideWatchdog(input: WatchdogInput): WatchdogAction {
  const { itemId, stall, current, now } = input;
  const used = recentResumes(input.resumes, now).length;
  const prompt = resumePrompt(input);

  // Same AI tool and machine first, while the item has retries and the choice
  // itself is not out. A crashed runner cannot be resumed where it was.
  if (used < WATCHDOG_MAX_RETRIES && input.currentUsable && stall.kind !== "crashed") {
    const wait = WATCHDOG_BACKOFF_MS[used];
    return {
      type: "resume",
      at: now + wait,
      attempt: used + 1,
      on: current,
      prompt,
      activity: `${itemId}: ${stall.cause} Resuming on ${label(current)} in ${minutes(wait)} min (try ${used + 1} of ${WATCHDOG_MAX_RETRIES}).`,
    };
  }

  const next = input.alternatives.find((a) => a.usable);
  if (next) {
    const to: WatchdogChoice = {
      aiTool: next.aiTool,
      model: next.model,
      effort: next.effort,
      machine: next.machine,
    };
    const movedMachine =
      to.aiTool === current.aiTool && to.model === current.model && to.machine !== current.machine;
    return {
      type: "switch",
      at: now,
      from: current,
      to,
      movedMachine,
      prompt,
      activity: movedMachine
        ? `${itemId}: ${stall.cause} Moved to ${to.machine}.`
        : `${itemId}: ${stall.cause} Continuing on ${label(to)}.`,
    };
  }

  // Nothing can continue. One message, then a timed look: the earliest time
  // anything says it is usable again, else a fixed recheck.
  const resets = input.alternatives
    .map((a) => a.usableAt)
    .filter((at): at is number => at !== null && at > now);
  const known = resets.length > 0;
  const retryAt = known ? Math.min(...resets) : now + WATCHDOG_RECHECK_MS;
  // The message is stored and read in any time zone, so it says how long, not a clock time.
  const when = `in ${formatDurationMinutes(Math.max(1, Math.round((retryAt - now) / 60_000)))}`;
  return {
    type: "tell-owner",
    retryAt,
    retryIsKnownReset: known,
    message: known
      ? `${itemId} is paused: every allowed AI tool and machine is out or failed. ${stall.cause} Loki tries again by itself ${when}, the earliest reset it knows of.`
      : `${itemId} is paused: every allowed AI tool and machine is out or failed, and none reports when it is back. ${stall.cause} Loki looks again by itself ${when}.`,
    activity: `${itemId}: paused, nothing allowed can continue. Next try ${when}.`,
  };
}

/**
 * A question the AI tool asked mid-run (PRD 0A.2 step 5): answered from the
 * PRD and the approval when they cover it, otherwise the item is parked and
 * the build goes on with the next item that does not depend on it.
 */
export type QuestionDecision =
  | { type: "answer"; from: "prd" | "approval"; answer: string }
  | { type: "park"; itemId: string; reason: string; continueWith: string | null };

export function decideQuestion(input: {
  itemId: string;
  question: string;
  /** What the PRD or the approval row says about it, when either covers it. */
  covered: { from: "prd" | "approval"; answer: string } | null;
  /** Items not yet built, in build order, with the items each depends on. */
  remaining: Array<{ id: string; dependsOn: string[] }>;
  /** Items already parked. */
  parked: string[];
}): QuestionDecision {
  if (input.covered) return { type: "answer", ...input.covered };
  const blocked = new Set([...input.parked, input.itemId]);
  const next = input.remaining.find(
    (item) => !blocked.has(item.id) && !item.dependsOn.some((dep) => blocked.has(dep)),
  );
  return {
    type: "park",
    itemId: input.itemId,
    reason: `Needs the owner: ${input.question}`,
    continueWith: next?.id ?? null,
  };
}
