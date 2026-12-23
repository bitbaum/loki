/** Which sites to look at again now (lib/atlas/refresh). Pure. */
import { HOUR_MS, MINUTE_MS } from "@/lib/constants/time";

/** A site that is said to be down is looked at again soon; one that answers, not. */
export const DOWN_MS = 5 * MINUTE_MS;
const UP_MS = 6 * HOUR_MS;
const PER_PASS = 6;

type Site = {
  projectId: string;
  liveUrl: string | null;
  snapshot: { ok: boolean; checkedAt: Date | null } | null;
};

/** The sites to look at again now: the ones said to be down first. */
export function sitesDue<S extends Site>(rows: readonly S[], now: number): S[] {
  const age = (s: S) => now - (s.snapshot?.checkedAt?.getTime() ?? 0);
  return rows
    .filter((s) => s.liveUrl && age(s) >= (s.snapshot && !s.snapshot.ok ? DOWN_MS : UP_MS))
    .sort(
      (a, b) => Number(a.snapshot?.ok ?? true) - Number(b.snapshot?.ok ?? true) || age(b) - age(a),
    )
    .slice(0, PER_PASS);
}
