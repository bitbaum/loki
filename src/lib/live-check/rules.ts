/**
 * Seen working live (R49, R52): what can be checked on the live site from an
 * item's own words, and what a check does to its status. Pure.
 */
import type { PrdChip, PrdItemStatus } from "@/lib/prd/status";

export type LiveStep = { url: string; expect: string[] };

export const LIVE_STEPS_MAX = 3;
const EXPECT_MAX = 5;

const SHOWS =
  /(?:^|[\s(`])(\/(?:[\w-]+(?:\/[\w-]+)*)?)`?[^/"“”.;]{0,60}?\b(?:shows?|says?|reads?|contains?)\b([^.;\n]*)/gi;
const QUOTED = /["“]([^"“”]{2,120})["”]/g;
const NEGATED = /\b(?:not|never|no longer|without|doesn't|isn't)\b/i;

/**
 * The pages to open and the words each must show, from sentences such as:
 * /pricing shows "Start free". Anything else in the item cannot be checked
 * from a page, and is not guessed at: then a person tries it.
 */
export function liveSteps(
  item: { tests: string | null; body: string | null },
  site: string,
): LiveStep[] {
  let origin: string;
  try {
    const url = new URL(site);
    if (url.protocol !== "https:" && url.protocol !== "http:") return [];
    origin = url.origin;
  } catch {
    return [];
  }
  const pages = new Map<string, string[]>();
  const text = [item.tests, item.body].filter(Boolean).join("\n");
  for (const [whole, path, rest] of text.matchAll(SHOWS)) {
    if (NEGATED.test(whole!)) continue;
    const words = [...rest!.matchAll(QUOTED)].map((m) => m[1]!.trim());
    if (words.length === 0) continue;
    const had = pages.get(path!) ?? [];
    pages.set(path!, [...new Set([...had, ...words])].slice(0, EXPECT_MAX));
  }
  return [...pages]
    .slice(0, LIVE_STEPS_MAX)
    .map(([path, expect]) => ({ url: `${origin}${path}`, expect }));
}

export type LiveCheck = {
  id: string;
  item: string;
  ok: boolean;
  seenBy: "loki" | "person";
  notes: string[];
  commit: string | null;
  /** Which pictures it kept. */
  pictures: ("phone" | "computer")[];
  /** ISO. */
  at: string;
};

const has = (s: PrdItemStatus, kind: PrdChip["kind"]) =>
  s.chips.some((c) => c.kind === kind && c.met);

/**
 * An item's status with what was seen on the live site. `checks`: this item's,
 * newest first.
 *
 *   newest one failed   back in the open queue, with the reason
 *   newest one passed   counts as its walk; live once its tests pass too
 *   none                never "live": merged and deployed is not seen working
 *
 * A failure from before the newest merge says nothing about that merge.
 */
export function withLiveCheck<T extends PrdItemStatus>(read: T, checks: readonly LiveCheck[]): T {
  if (read.status !== "built" && read.status !== "verified" && read.status !== "live") return read;
  const mergedAt = read.pullRequest?.mergedAt ?? null;
  const newest = checks.find((c) => !mergedAt || Date.parse(c.at) >= Date.parse(mergedAt)) ?? null;
  if (newest && !newest.ok) {
    const worked = checks.some((c) => c.ok);
    return {
      ...read,
      status: read.session ? "in-progress" : "not-started",
      brokenLive: true,
      reason: `${worked ? "It worked before and is broken now" : "It does not work on the live site"}: ${newest.notes[0] ?? "no reason was given"}`,
    };
  }
  if (newest) {
    const chips: PrdChip[] = [
      ...read.chips.filter((c) => c.kind !== "walk"),
      { kind: "walk", label: "Seen working on the live site", met: true },
    ];
    // No merge to test: finished by its owner's word, then seen working.
    if (has(read, "done-word"))
      return {
        ...read,
        chips,
        status: "live",
        reason: `Marked done, and seen working on the live site by ${newest.seenBy === "loki" ? "Loki" : "a person"}.`,
      };
    if (has(read, "tests") && has(read, "live"))
      return {
        ...read,
        chips,
        status: "live",
        reason: `Merged, tested, and seen working on the live site by ${newest.seenBy === "loki" ? "Loki" : "a person"}.`,
      };
    return { ...read, chips };
  }
  if (read.status !== "live") return read;
  return {
    ...read,
    status: "verified",
    chips: [...read.chips, { kind: "walk", label: "Not seen working live yet", met: false }],
    reason: "Merged, tested and in the production build. Not seen working on the live site yet.",
  };
}

/** Days a passed check stands before Loki looks again. */
const AGAIN_AFTER_MS = 24 * 60 * 60_000;

/** Whether Loki's browser looks at an item now. */
export function dueForCheck(
  item: { inProduction: boolean; commit: string | null; steps: readonly LiveStep[] },
  newest: Pick<LiveCheck, "commit" | "at" | "seenBy" | "ok"> | null,
  now: number,
): boolean {
  if (!item.inProduction || item.steps.length === 0) return false;
  if (!newest || newest.commit !== item.commit) return true;
  return now - Date.parse(newest.at) >= AGAIN_AFTER_MS;
}
