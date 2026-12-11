/**
 * What Platform's own checks on the server found, as machine facts (redesign
 * PRD 7.3.1 point 2). The server's alerting already hands every line to Loki
 * (POST /api/notify/box), where it is kept as an open alert until it is
 * resolved. Two kinds of line are facts about the machine, and the
 * suggestions read them:
 *
 *   "⚙️ STILL FAILING: unit-a; unit-b"      scheduled jobs that keep failing
 *   "🚨 DISK GC could not free space — …"   the automatic cleanup found
 *                                           nothing it may remove
 *
 * Pure. Only open alerts from the server, and only ones said recently: a
 * line last said a week ago says nothing about today, while a job that has
 * failed for days is said again every few minutes and stays.
 */
export type PlatformAlert = {
  title: string;
  description: string | null;
  /**
   * When the line was last said. A repeated line is one stored row whose
   * creation time is its FIRST time, so the caller gives the last time it
   * was raised when that is recorded, and the creation time only otherwise.
   */
  at: Date;
};

export type PlatformFacts = {
  failedUnits: string[];
  lastCleanup: { at: number; freedBytes: number } | null;
};

/** A line older than this is not a fact about the machine now. */
export const PLATFORM_FACT_MAX_AGE_MS = 24 * 3_600_000;

/** A unit's name as systemd writes one: no spaces, no sentence. */
const UNIT = /^[A-Za-z0-9@_.:-]{2,80}$/;

export function platformFacts(alerts: readonly PlatformAlert[], now: number): PlatformFacts {
  const failed = new Set<string>();
  let lastCleanup: PlatformFacts["lastCleanup"] = null;
  for (const alert of alerts) {
    const at = alert.at.getTime();
    if (!Number.isFinite(at) || now - at > PLATFORM_FACT_MAX_AGE_MS || at > now) continue;
    const line = [alert.title, alert.description].filter(Boolean).join(": ");
    const failing = /STILL FAILING:\s*(.+)$/.exec(line)?.[1];
    if (failing) {
      for (const name of failing.split(/[;,]\s*/).map((part) => part.trim())) {
        // Only what reads as a unit's name; a sentence is not made into one.
        if (UNIT.test(name)) failed.add(name);
      }
    }
    if (/DISK GC could not free space/i.test(line) && (!lastCleanup || at > lastCleanup.at)) {
      lastCleanup = { at, freedBytes: 0 };
    }
  }
  return { failedUnits: [...failed].sort(), lastCleanup };
}
