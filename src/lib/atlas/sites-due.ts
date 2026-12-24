/** Which sites to look at again now (lib/atlas/refresh). Pure. */
import { siteOkOf } from "@/lib/site-down";
import { HOUR_MS, MINUTE_MS } from "@/lib/constants/time";

/** A site that is said to be down is looked at again soon; one that answers, not. */
export const DOWN_MS = 5 * MINUTE_MS;
const UP_MS = 6 * HOUR_MS;
const PER_PASS = 6;

type Site = {
  projectId: string;
  liveUrl: string | null;
  snapshot: { ok: boolean; error?: string | null; checkedAt: Date | null } | null;
};

/** The sites to look at again now: the ones said to be down first. */
export function sitesDue<S extends Site>(rows: readonly S[], now: number): S[] {
  const age = (s: S) => now - (s.snapshot?.checkedAt?.getTime() ?? 0);
  const down = (s: S) => siteOkOf(s.snapshot?.ok ?? null, s.snapshot?.error) === false;
  return rows
    .filter((s) => s.liveUrl && age(s) >= (down(s) ? DOWN_MS : UP_MS))
    .sort((a, b) => Number(down(b)) - Number(down(a)) || age(b) - age(a))
    .slice(0, PER_PASS);
}
