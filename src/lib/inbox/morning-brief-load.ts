/**
 * Reads what the morning brief says (lib/inbox/morning-brief is the rules).
 * Every read is the same one another screen already makes: the status model,
 * the Inbox's list, the run ledger. One that fails leaves its line out.
 */
import { listRecentRuns } from "@/db/queries/orchestration-runs";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { readInbox } from "./list-shared";
import { ownerClock } from "@/lib/status/model";
import { readStatus } from "@/lib/status/read";
import {
  briefGreeting,
  morningBrief,
  overnightWindow,
  type BriefLine,
  type OvernightFacts,
} from "./morning-brief";

export type MorningBrief = {
  greeting: string;
  /** "Thursday, 10 December", in the reader's zone. */
  date: string;
  /** The day it is for (YYYY-MM-DD), so "hide until tomorrow" knows tomorrow. */
  day: string;
  lines: BriefLine[];
};

export async function loadMorningBrief(userId: string, now = new Date()): Promise<MorningBrief> {
  // The day, the greeting and "overnight" are the reader's own.
  const timeZone = getActiveTimezone(await getUserPreferences(userId).catch(() => null));
  const window = overnightWindow(now, timeZone);
  const [status, inbox, runs] = await Promise.all([
    readStatus(userId, now).catch(() => null),
    readInbox(userId).catch(() => null),
    listRecentRuns(userId, { limit: 50, sinceMs: now.getTime() - window.from + 6 * 3_600_000 })
      .then((rows) => rows)
      .catch(() => null),
  ]);

  let overnight: OvernightFacts | null = null;
  if (runs) {
    overnight = { succeeded: 0, failed: 0, other: 0 };
    for (const run of runs) {
      const ended = run.finishedAt?.getTime();
      if (!ended || ended < window.from || ended > window.to) continue;
      if (run.outcome === "success") overnight.succeeded += 1;
      else if (run.outcome === "error" || run.outcome === "timeout" || run.outcome === "hang")
        overnight.failed += 1;
      else overnight.other += 1;
    }
  }

  // "Needs you" is the Inbox's first line and the Inbox's count: the list
  // below the brief, so the two cannot say different numbers.
  const top = inbox ? (inbox.recent[0]?.rows[0] ?? inbox.older[0] ?? null) : null;

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hour12: false,
      timeZone,
    }).format(now),
  );
  return {
    greeting: briefGreeting(hour),
    date: new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone,
    }).format(now),
    day: new Intl.DateTimeFormat("en-CA", { timeZone }).format(now),
    lines: morningBrief({
      overnight,
      needsYou: inbox
        ? {
            top: top ? { label: `${top.who}: ${top.text}`, href: top.href } : null,
            total: inbox.total,
          }
        : null,
      status,
      clock: ownerClock,
    }),
  };
}
