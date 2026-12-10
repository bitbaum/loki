/**
 * Reads what the morning brief says (lib/inbox/morning-brief is the rules).
 * Every read is the same one another screen already makes: the status model,
 * the needs-you list, the run ledger. One that fails leaves its line out.
 */
import { listRecentRuns } from "@/db/queries/orchestration-runs";
import { composeNeedsYou } from "@/lib/needs-you";
import { loadNeedsYouExtras } from "@/lib/needs-you-server";
import { ownerClock } from "@/lib/status/model";
import { readStatus } from "@/lib/status/read";
import {
  briefGreeting,
  morningBrief,
  overnightWindow,
  type BriefLine,
  type OvernightFacts,
} from "./morning-brief";

/** One zone for now: the app has one owner, in Zurich (see ownerClock). */
const OWNER_ZONE = "Europe/Zurich";

export type MorningBrief = {
  greeting: string;
  /** "Thursday, 10 December", in the reader's zone. */
  date: string;
  /** The day it is for (YYYY-MM-DD), so "hide until tomorrow" knows tomorrow. */
  day: string;
  lines: BriefLine[];
};

export async function loadMorningBrief(userId: string, now = new Date()): Promise<MorningBrief> {
  const window = overnightWindow(now, OWNER_ZONE);
  const [status, extras, runs] = await Promise.all([
    readStatus(userId, now).catch(() => null),
    loadNeedsYouExtras(userId).catch(() => null),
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

  const composed = extras
    ? composeNeedsYou({
        projects: [],
        approvals: extras.approvals,
        feedbackCount: 0,
        widgetCount: 0,
        alerts: extras.alerts,
        systemAlertCount: extras.systemAlertCount,
      })
    : null;
  const top = composed?.items.find((item) => item.tier !== "tidy") ?? null;

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hour12: false,
      timeZone: OWNER_ZONE,
    }).format(now),
  );
  return {
    greeting: briefGreeting(hour),
    date: new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: OWNER_ZONE,
    }).format(now),
    day: new Intl.DateTimeFormat("en-CA", { timeZone: OWNER_ZONE }).format(now),
    lines: morningBrief({
      overnight,
      needsYou: composed
        ? { top: top ? { label: top.label, href: top.href } : null, total: composed.total }
        : null,
      status,
      clock: ownerClock,
    }),
  };
}
