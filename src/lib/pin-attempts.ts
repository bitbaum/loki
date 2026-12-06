/**
 * How often a PIN may be tried, for one account, across every place a PIN is
 * checked: unlocking the private zone, unlocking the shell, changing the PIN
 * and switching it off. One count, so trying at one door uses up the tries at
 * the others.
 *
 * Three windows under one key (`pin-guess:<userId>`): 5 a minute, 30 an hour,
 * 100 a day. Every try counts, right or wrong; a person mistyping a PIN never
 * comes near them.
 *
 * The counts live in this process's memory (limitkit's bounded store), so a
 * restart clears them. Keeping them in the database is a follow-up.
 */
import { MemoryStore, slidingWindow, type Store } from "@bitbaum/limitkit";

const MINUTE = 60 * 1000;

export const PIN_ATTEMPT_WINDOWS = {
  minute: { limit: 5, windowMs: MINUTE },
  hour: { limit: 30, windowMs: 60 * MINUTE },
  day: { limit: 100, windowMs: 24 * 60 * MINUTE },
} as const;

export type PinAttemptGuard = (userId: string, now?: number) => boolean;

/**
 * A guard over one store. True = the try may go ahead, and is counted; false =
 * over a limit, and nothing is counted (a refused try does not extend the
 * wait). The day limiter is the one that writes, so the key keeps a day of
 * timestamps and the two shorter windows read the same list.
 */
export function createPinAttemptGuard(store: Store = new MemoryStore()): PinAttemptGuard {
  const minute = slidingWindow(PIN_ATTEMPT_WINDOWS.minute, store);
  const hour = slidingWindow(PIN_ATTEMPT_WINDOWS.hour, store);
  const day = slidingWindow(PIN_ATTEMPT_WINDOWS.day, store);
  return (userId, now = Date.now()) => {
    const key = `pin-guess:${userId}`;
    if (!minute.peek(key, now).allowed) return false;
    if (!hour.peek(key, now).allowed) return false;
    return day.check(key, now).allowed;
  };
}

/** The app's one guard. */
export const allowPinAttempt: PinAttemptGuard = createPinAttemptGuard();
