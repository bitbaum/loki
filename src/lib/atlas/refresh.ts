/**
 * Look at a project's site again, so "Site is down" is about now (R123). A
 * site was looked at once, when its address was saved: one slow answer that
 * minute said "down" for weeks.
 *
 * Runs behind the pages that show the answer; no page waits for it.
 */
import { getAtlasRows, saveSiteSnapshot } from "@/db/queries/atlas";
import { probeSite } from "@/lib/atlas/probe";
import { DOWN_MS, sitesDue } from "@/lib/atlas/sites-due";

const lastPass = new Map<string, number>();

export function refreshStaleSites(userId: string, now = Date.now()): void {
  if (now - (lastPass.get(userId) ?? 0) < DOWN_MS) return;
  lastPass.set(userId, now);
  void (async () => {
    for (const s of sitesDue(await getAtlasRows(userId), now)) {
      await saveSiteSnapshot(userId, s.projectId, await probeSite(s.liveUrl!));
    }
  })().catch((e) => console.warn("[atlas] site check failed:", e));
}
