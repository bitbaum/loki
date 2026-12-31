/**
 * What the command loop knows about itself between polls: which process it
 * is, what it is handling, and whether the bridge said a command is waiting.
 *
 * Kept apart from the loop (poller.ts) so the three rules can be read and
 * tested on their own:
 *
 *  1. A poll is never cut short from here. The server may already have
 *     claimed a command for it, and a reply nobody reads is a command that
 *     waits out its lease. A wake ends the rest between polls instead.
 *  2. A command is handled once at a time. If it is handed over again while
 *     it is still in hand (its lease ran out during a long wait), the first
 *     hand-over answers for it.
 *  3. A command that waits for a person at this computer does not hold up
 *     the rest. A question on the screen there must not keep a terminal from
 *     opening.
 *  4. Work that goes on after the loop moved on (a cleanup, an update) stays
 *     in hand until it answers. Out of hand and unanswered, it reads to the
 *     server as a reply lost on the way, and is handed over again at every
 *     poll, ahead of everything else.
 */
import { randomUUID } from 'node:crypto'
import type { PollAsker } from '@/lib/command-poll'

/** This process, to the server (lib/command-poll). New on every start. */
const POLLER_ID = randomUUID()

const inHand = new Set<string>()
/** Work that goes on beside the loop and has not answered yet. */
const goingOn = new Set<string>()

/** Who asks and what is in hand, as each poll says it. */
export function pollAsker(): PollAsker {
  return { poller: POLLER_ID, holding: [...new Set([...inHand, ...goingOn])] }
}

/** Take a command in hand. False when this very command is in hand already. */
export function takeInHand(id: string): boolean {
  if (inHand.has(id) || goingOn.has(id)) return false
  inHand.add(id)
  return true
}

export function outOfHand(id: string): void {
  inHand.delete(id)
}

/**
 * This command's work goes on after the loop moved on, and answers when it
 * is done. False when it is going on already: one served twice is one job.
 */
export function goesOn(id: string): boolean {
  if (goingOn.has(id)) return false
  goingOn.add(id)
  return true
}

/** The work that went on has given its answer, or tried to. */
export function answered(id: string): void {
  goingOn.delete(id)
}

let wakePending = false
let endRest: (() => void) | null = null

/** The bridge says a command arrived: the loop looks now, not in two seconds. */
export function wakeCommandLoop(): void {
  wakePending = true
  endRest?.()
}

/** Called as a poll goes out: it will see whatever the last wake was about. */
export function pollGoesOut(): void {
  wakePending = false
}

/**
 * Rest between polls, for at most `ms`. Ends at once when a wake arrives, or
 * when one already arrived while the last poll was on its way.
 */
export function restUntilWake(ms: number): Promise<void> {
  if (wakePending) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      if (endRest === finish) endRest = null
      resolve()
    }
    const timer = setTimeout(finish, ms)
    endRest = finish
  })
}

/**
 * These wait for a person at this computer: the question whether a screen
 * may be shown, and the one whether it may be shown while they are away.
 */
const WAITS_FOR_A_PERSON = new Set(['remote_start', 'away_ask'])

export function waitsForAPerson(type: string): boolean {
  return WAITS_FOR_A_PERSON.has(type)
}

const lines = new Map<string, Promise<void>>()

/**
 * Run a command that waits for a person, apart from the loop. Commands of
 * one kind keep their order (a second question follows the first); the loop
 * itself goes straight back to polling.
 */
export function runApart(type: string, task: () => Promise<void>): void {
  const before = lines.get(type) ?? Promise.resolve()
  const next = before.then(task).catch((error: unknown) => {
    console.warn('[poller] a command that waits for a person failed:', (error as Error)?.message ?? 'unknown error')
  })
  lines.set(type, next)
  void next.then(() => {
    if (lines.get(type) === next) lines.delete(type)
  })
}

/** For tests: forget everything, as a fresh process would. */
export function resetCommandIntakeForTests(): void {
  inHand.clear()
  goingOn.clear()
  wakePending = false
  endRest = null
  lines.clear()
}
