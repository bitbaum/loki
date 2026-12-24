/**
 * Every capacity threshold, in one file (redesign PRD 3.2, 7.3). A gate, a
 * suggestion and a card that says "disk is nearly full" read the same number
 * from here, so they cannot disagree.
 *
 * Numbers marked "proposal" are the PRD's proposals; the owner can change
 * them. None of them is a measurement.
 */
const GB = 1024 ** 3;

export const MACHINE_THRESHOLDS = {
  disk: {
    /** Warn at this share used, or under this much free. The server's own cleanup
     *  starts at the same share; its phone alarm follows at 85% when that did
     *  not help (scripts/hetzner/install-disk-gc.sh, install-host-alerts.sh). */
    warnUsed: 0.8,
    warnFreeBytes: 15 * GB,
    /** Bad at this share used, or under this much free. No heavy step runs. */
    badUsed: 0.95,
    badFreeBytes: 5 * GB,
    /** A fallback verify on the cloud builder runs only under this. */
    fallbackVerifyUsed: 0.9,
  },
  memory: {
    /** A heavy step needs at least this much available. */
    heavyStepAvailableBytes: 3 * GB,
    /** The fallback verify needs more, and a calm machine. */
    fallbackVerifyAvailableBytes: 5 * GB,
    fallbackVerifyMaxLoad: 4,
  },
  swap: {
    /** Worth saying. It never holds a start by itself: swap keeps cold pages of
     *  idle programs while memory is free (R98). */
    highUsed: 0.6,
  },
  load: {
    /** Above this many times the core count … */
    perCore: 1.5,
    /** … for this long. */
    forMs: 15 * 60_000,
  },
  /** A person's own computer needs this much free to start a session (D10, proposal). */
  ownComputerSessionFreeBytes: 15 * GB,
  /** A heartbeat is stale after this many missed intervals. */
  staleHeartbeatIntervals: 3,
  /** A session is idle after this long with no output, unless it waits for its owner. */
  idleSessionMs: 6 * 60 * 60_000,
  /** The owner hears about capacity only after every allowed machine has failed this long (proposal). */
  tellOwnerAfterMs: 6 * 60 * 60_000,
  /** Queued work waiting this long, this many times in a day, argues for more capacity. */
  queuedWaitMs: 10 * 60_000,
  queuedWaitTimesPerDay: 2,
} as const;
