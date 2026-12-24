/** The facts for "What's going on?" (R68), read for the session's own person. */
import { listRunsForSessionIndex } from "@/db/queries/orchestration-runs";
import { getProjectState } from "@/db/queries/project-states";
import { getUserProjects } from "@/db/queries/user-projects";
import { FIX_SHIP_STATE, type FixShipping } from "@/lib/feedback/fix-shipping";
import { readInbox } from "@/lib/inbox/list-shared";
import { sessionKey } from "@/lib/inbox/subject";
import { machineNameFor } from "@/lib/machine-name";
import { loadMachineNames } from "@/lib/machine-names-load";
import { loadProjectPrd } from "@/lib/prd/project-load";
import { projectTitle } from "@/lib/project-display";
import { baseProjectKey } from "@/lib/run-tab";
import {
  buildGoingOn,
  goingOnSince,
  type GoingOn,
  type GoingOnLine,
  type GoingOnRun,
} from "@/lib/session-going-on";
import { loadSessionIndex } from "@/lib/session-index-load";

/** The plan is read from GitHub: the rest is not kept waiting for it. */
const PLAN_MS = 8_000;
/** Work that finished since may have started this long before. */
const RUN_MAX_MS = 24 * 3_600_000;

const FIX_WORDS: Partial<Record<FixShipping["state"], string>> = {
  [FIX_SHIP_STATE.PR_OPEN]: "is open",
  [FIX_SHIP_STATE.PR_CLOSED]: "was closed without being merged",
  [FIX_SHIP_STATE.MERGED]: "is merged",
  [FIX_SHIP_STATE.DEPLOYING]: "is merged and going live",
  [FIX_SHIP_STATE.DEPLOYED]: "is live",
  [FIX_SHIP_STATE.DEPLOY_FAILED]: "is merged, but did not go live",
};

type Run = Awaited<ReturnType<typeof listRunsForSessionIndex>>[number];

function workOf(run: Run): GoingOnRun["work"] {
  const fix = run.payload?.fix;
  const words = fix && FIX_WORDS[fix.state];
  if (fix?.pr && words) return { text: `Change #${fix.pr.number} ${words}`, url: fix.pr.url };
  const seen = run.payload?.evidence;
  return seen ? { text: "Its work is on GitHub", url: seen.url } : null;
}

const within = <T>(work: Promise<T>, ms: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** Null: this person has no such session. */
export async function loadGoingOn(
  userId: string,
  ask: { machine: string; tab: string; since: number | null },
  now = Date.now(),
): Promise<GoingOn | null> {
  const sessions = await loadSessionIndex(userId, now);
  const tab = ask.tab.toLowerCase();
  const session = sessions.find((s) => s.machine === ask.machine && s.tab?.toLowerCase() === tab);
  if (!session) return null;

  const since = goingOnSince(ask.since, now);
  const key = baseProjectKey(session.projectKey).toLowerCase();
  const unread: string[] = [];
  const orSay = <T>(work: Promise<T>, instead: T, what: string): Promise<T> =>
    work.catch(() => {
      unread.push(what);
      return instead;
    });
  const [allRuns, projects, names, inbox, state] = await Promise.all([
    orSay(listRunsForSessionIndex(userId, now - since.at + RUN_MAX_MS), [], "finished work"),
    getUserProjects(userId).catch(() => []),
    loadMachineNames(userId),
    orSay(readInbox(userId), null, "what needs you"),
    getProjectState(userId, session.tab ?? session.projectKey).catch(() => null),
  ]);
  const runs = allRuns.filter((r) => baseProjectKey(r.projectKey ?? "").toLowerCase() === key);
  const project = projects.find((p) => p.name.toLowerCase() === key) ?? null;
  const projectId = project?.entityProjectId ?? null;
  const titleOf = (k: string) =>
    projectTitle(
      projects.find((p) => p.name.toLowerCase() === baseProjectKey(k).toLowerCase()) ?? { name: k },
    );

  const slug = runs.find((r) => r.id === session.runId)?.payload?.prdBuild?.slug;
  const plan =
    project && projectId && project.gitUrl
      ? await within(
          loadProjectPrd({
            viewerId: userId,
            ownerId: userId,
            project: { id: projectId, name: project.name },
            userProject: project,
            gitUrl: project.gitUrl,
            slug,
          }),
          PLAN_MS,
        ).catch(() => null)
      : undefined;
  if (plan === null) unread.push("the plan");

  const about = sessionKey(session.tab ?? session.id);
  const who = titleOf(session.projectKey);
  const needs: GoingOnLine[] = inbox
    ? [...inbox.recent.flatMap((g) => g.rows), ...inbox.older]
        .filter((row) => row.about?.includes(about) || row.who === who)
        .slice(0, 5)
        .map((row) => ({ text: row.text, href: row.href, at: row.at }))
    : [];

  return buildGoingOn({
    session,
    sessions,
    projectTitle: titleOf,
    machineName: machineNameFor(names, session.machine),
    runs: runs.map((r) => ({
      id: r.id,
      title: r.payload?.sessionTitle ?? null,
      finishedAt: r.finishedAt?.toISOString() ?? null,
      outcome: r.outcome ?? null,
      work: workOf(r),
    })),
    plan: plan?.state === "ready" && projectId ? { data: plan.data, projectId } : null,
    ownNext: state?.sessionNext ?? null,
    needs,
    unread,
    since,
    now,
  });
}
