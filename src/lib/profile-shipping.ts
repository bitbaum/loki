/**
 * What a builder's public profile may say about their work (redesign PRD
 * 6.9.1, item R24): counted by Loki from finished work, never typed, and
 * only for projects the person shows publicly.
 *
 * Pure. The profile is a public page: a run on a project that is not public
 * (client work without the client's consent, a project with no public face)
 * is not counted and its name is never shown.
 */

const DAY = 24 * 3_600_000;
const WEEK = 7 * DAY;

const key = (name: string) => name.trim().toLowerCase();

/** Only the runs of projects on the public list, matched by name without case. */
export function publicRunsOnly<T extends { projectKey: string }>(
  runs: readonly T[],
  publicNames: readonly string[],
): T[] {
  const shown = new Set(publicNames.map(key));
  return runs.filter((run) => shown.has(key(run.projectKey)));
}

export type ShippingStats = {
  /** Changes shipped in the last 30 days. */
  shipped30: number;
  /** Changes shipped per week, oldest first; the last is the week ending now. */
  weeks: number[];
  /** The busiest week's count, for the chart's scale; 0 when nothing shipped. */
  peak: number;
};

/**
 * From the times work finished successfully. A time in the future or one
 * that cannot be read is left out, not counted somewhere.
 */
export function shippingStats(input: {
  shippedAt: readonly Date[];
  now: Date;
  weeks?: number;
}): ShippingStats {
  const count = input.weeks ?? 12;
  const now = input.now.getTime();
  const weeks = Array.from({ length: count }, () => 0);
  let shipped30 = 0;
  for (const at of input.shippedAt) {
    const t = at.getTime();
    if (!Number.isFinite(t) || t > now) continue;
    const age = now - t;
    if (age <= 30 * DAY) shipped30 += 1;
    const weeksAgo = Math.floor(age / WEEK);
    if (weeksAgo < count) weeks[count - 1 - weeksAgo]! += 1;
  }
  return { shipped30, weeks, peak: Math.max(0, ...weeks) };
}

/** The chart in words, for someone who cannot see it. */
export function shippingWords(stats: ShippingStats): string {
  const total = stats.weeks.reduce((n, w) => n + w, 0);
  if (total === 0) return `Nothing shipped in the last ${stats.weeks.length} weeks.`;
  const busy = stats.weeks.filter((w) => w > 0).length;
  return `${total} ${total === 1 ? "change" : "changes"} shipped in the last ${stats.weeks.length} weeks, in ${busy} of them; most in one week: ${stats.peak}.`;
}
