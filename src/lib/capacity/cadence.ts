/**
 * When the runner sends its heartbeat: at once when `admit` changes, every
 * RUNNER_QUEUED_PUSH_MS while work waits for this machine, soon again after
 * one that did not arrive, otherwise at the heartbeat cadence
 * (lib/constants/runner). No imports beyond that.
 */
import { nextPushDelayMs } from "@/lib/constants/runner";

type Admit = { ok: boolean; reason: string | null };

/** `observe` pushes when the answer differs from the one last sent. */
export function createAdmitTracker(push: () => void) {
  let sent: string | null = null;
  const key = (a: Admit) => `${a.ok}:${a.reason ?? ""}`;
  return {
    sent(admit: Admit) {
      sent = key(admit);
    },
    observe(admit: Admit) {
      // Nothing sent yet: the first heartbeat is on its way and says it.
      if (sent === null || sent === key(admit)) return;
      sent = key(admit);
      push();
    },
  };
}

type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** One timer to the next heartbeat, set again after every push. */
export function createHeartbeatSchedule(push: () => void, timers: Timers = realTimers) {
  let handle: unknown = null;
  const stop = () => {
    if (handle !== null) timers.clear(handle);
    handle = null;
  };
  return {
    /** `lost`: how many heartbeats in a row did not arrive. */
    arm(queuedHere: number | null, lost = 0) {
      stop();
      handle = timers.set(
        () => {
          handle = null;
          push();
        },
        nextPushDelayMs(queuedHere, lost),
      );
    },
    stop,
  };
}
