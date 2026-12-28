/**
 * What a day wasted in every project of one account, kept as lines in the Inbox
 * (PRD compute-continuity R957; the rules are in day.ts). From the daily timer.
 * It reads and says; only a press changes anything (stop.ts).
 */
import {
  dismissAlertsById,
  insertAlert,
  listRecentAlertsOfType,
  rewordAlert,
} from "@/db/queries/alerts";
import { getUserProjects } from "@/db/queries/user-projects";
import { githubAsk } from "@/lib/ci-checks-read";
import { parseGithubRepo } from "@/lib/github-commits";
import { getGithubToken } from "@/lib/github-token";
import { ALL_PROJECTS, wasteOfTheDay } from "./day";
import { readDay } from "./day-github";
import { planWasteAlerts, type Waste } from "./model";

export const DAY_TYPE = "waste_day";
const DAY = 24 * 60 * 60_000;
const LOOK_BACK = 60 * DAY;
/** "Leave it", or a fix that was started: not said again for two weeks. */
const QUIET = 14 * DAY;

/** Keeps one line per finding; returns how many there are now, null when GitHub is not connected. */
export async function tellWasteOfTheDay(userId: string, now = Date.now()): Promise<number | null> {
  const seen = new Set<string>();
  const projects = (await getUserProjects(userId)).flatMap((p) => {
    const at = parseGithubRepo(p.gitUrl ?? "");
    const repo = at ? `${at.owner}/${at.repo}` : null;
    if (!repo || seen.has(repo.toLowerCase())) return [];
    seen.add(repo.toLowerCase());
    return [{ id: p.id, key: p.name, repo }];
  });
  if (projects.length === 0) return null;
  const token = await getGithubToken(userId);
  if (!token) return null;
  const [day, before] = await Promise.all([
    readDay(githubAsk(token), projects, now),
    listRecentAlertsOfType(userId, DAY_TYPE, new Date(now - LOOK_BACK)),
  ]);
  const found = wasteOfTheDay(day.projects);
  const plan = planWasteAlerts({
    found,
    before: before.filter(
      (a) => !a.dismissed || (a.dismissedAt !== null && now - a.dismissedAt.getTime() < QUIET),
    ),
    read: new Set([
      ...day.projects.map((p) => `project:${p.id}`),
      ...(day.whole ? [ALL_PROJECTS] : []),
    ]),
  });
  const words = (w: Waste) => ({
    title: w.title,
    description: w.why,
    metadata: { key: w.key, source: w.source, projectKey: w.projectKey, act: w.act, seenAt: now },
  });
  await dismissAlertsById(userId, plan.close);
  for (const { id, waste } of plan.reword) await rewordAlert(userId, id, words(waste));
  for (const waste of plan.raise)
    await insertAlert({
      userId,
      type: DAY_TYPE,
      severity: "info",
      actionUrl: "/inbox",
      ...words(waste),
    });
  return found.length;
}
