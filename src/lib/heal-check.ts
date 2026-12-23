/**
 * Loki kills a test session of its own after every deploy and sees whether it
 * comes back (redesign PRD R136): stopped with its reason written down, back
 * in the same folder within a minute, with a note of where things stood. The
 * session is asked nothing, so the check uses no AI. Pure; the runner's part
 * is desktop/src/main/heal-check.
 */
import { endsToAnnounce, type SessionEnd } from "@/lib/session-end";

export type HealCheck = {
  at: string;
  ok: boolean;
  /** From the kill until the session was back; null when it never was. */
  seconds: number | null;
  /** What went wrong, in words; null when it all worked. */
  problem: string | null;
};

export const HEAL_CHECK_MAX_MS = 60_000;
const CHECK_PROJECT = "loki-check";

export const healCheckTab = (id: string): string => `${CHECK_PROJECT}~${id}`;

/** The test session is nobody's work: no list, count or bell has it. */
export function isHealCheckTab(tab: string): boolean {
  return tab.toLowerCase().startsWith(`${CHECK_PROJECT}~`);
}

export function judgeHealCheck(input: {
  killedAt: number;
  end: SessionEnd | null;
  /** Its terminal is open again. */
  live: boolean;
  /** The folder it is in now, and the one it was started in. */
  folder: string | null;
  expectedFolder: string;
  /** The note the resumed session would be given. */
  brief: string | null;
  now: number;
}): HealCheck {
  const { end, killedAt } = input;
  const resumedAt = end?.resumedAt ? Date.parse(end.resumedAt) : null;
  const seconds = resumedAt === null ? null : Math.round((resumedAt - killedAt) / 1000);
  const problem = !end
    ? "the stop was not written down"
    : end.why !== "crash"
      ? `the stop was written down as "${end.why}"`
      : end.notResumed
        ? `it was not resumed: ${end.notResumed}`
        : resumedAt === null || !input.live
          ? "it did not come back within a minute"
          : resumedAt - killedAt > HEAL_CHECK_MAX_MS
            ? `it took ${seconds} seconds to come back`
            : input.folder !== input.expectedFolder
              ? "it came back in another folder"
              : !input.brief?.includes(input.expectedFolder)
                ? "it got no note of where things stood"
                : endsToAnnounce([end], [end.tab], input.now).length === 0
                  ? "its owner would not have been told"
                  : null;
  return { at: new Date(input.now).toISOString(), ok: problem === null, seconds, problem };
}

export function sanitizeHealCheck(raw: unknown): HealCheck | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r.at !== "string" || !Number.isFinite(Date.parse(r.at)) || typeof r.ok !== "boolean")
    return null;
  return {
    at: r.at,
    ok: r.ok,
    seconds: typeof r.seconds === "number" && Number.isFinite(r.seconds) ? r.seconds : null,
    problem: typeof r.problem === "string" ? r.problem.slice(0, 300) : null,
  };
}

/** "A stopped test session was back after 24 seconds". */
export function healCheckWords(c: HealCheck): string {
  return c.ok
    ? `A stopped test session was back after ${c.seconds} seconds`
    : `A stopped test session did not come back as it should: ${c.problem}`;
}
