/**
 * Looks for work that runs for nothing and raises it while it runs (PRD
 * compute-continuity R950, R951; the rules are in model.ts). Asked from the
 * machines' own heartbeat, so it looks only while somebody is working: at most
 * once a minute per account, and only at projects worked on lately. One request
 * to GitHub per project.
 *
 * It never stops anything itself: the press is the person's (stop.ts). Work
 * that waits for a computer moves by itself only when they set that machine
 * to automatic (lib/switch-policy).
 */
import {
  dismissAlertsById,
  insertAlert,
  listRecentAlertsOfType,
  rewordAlert,
} from "@/db/queries/alerts";
import { listRunsForSessionIndex } from "@/db/queries/orchestration-runs";
import { getUserProjects } from "@/db/queries/user-projects";
import { githubAsk, type AskGithub } from "@/lib/ci-checks-read";
import { isDemoUserId } from "@/lib/demo-guard";
import { parseGithubRepo } from "@/lib/github-commits";
import { getGithubToken } from "@/lib/github-token";
import { startsCloudCouldTake } from "@/lib/reroute-queue";
import { baseProjectKey } from "@/lib/run-tab";
import { readSwitchPolicy } from "@/lib/machines/switch-policy-store";
import { UNREAD_SWITCH_POLICY, maySwitchAutomatically } from "@/lib/switch-policy";
import type { Status } from "@/lib/status/model";
import { readStatusOnce } from "@/lib/status/read";
import { fullMachine, planWasteAlerts, wastedChecks, type Waste } from "./model";
import { toCheckRuns } from "./github";
import { endWaste } from "./stop";

const TYPE = "waste_now";
const EVERY_MS = 60_000;
/** Worked on this lately: its checks may be running. */
const BUSY_MS = 2 * 60 * 60_000;
const PROJECTS_MAX = 6;
/** An occurrence put away stays put away for at least this long. */
const REMEMBER_MS = 24 * 60 * 60_000;

/** "owner/repo" to its default branch. It hardly ever changes. */
const defaults = new Map<string, string>();

async function defaultBranchOf(ask: AskGithub, repo: string): Promise<string | null> {
  const had = defaults.get(repo);
  if (had) return had;
  const res = await ask(repo);
  if (!res.ok) return null;
  const branch = ((await res.json()) as { default_branch?: unknown }).default_branch;
  if (typeof branch !== "string" || !branch) return null;
  defaults.set(repo, branch);
  return branch;
}

/** The names of the projects somebody works on now, or did a moment ago. */
async function busyProjects(userId: string, status: Status): Promise<Set<string>> {
  const runs = await listRunsForSessionIndex(userId, BUSY_MS, 100).catch(() => []);
  const names = [
    ...runs.map((r) => r.projectKey),
    ...status.machines.flatMap((m) => m.sessions.map((s) => (s.outside ? s.project : s.tab))),
  ];
  return new Set(names.flatMap((n) => (n ? [baseProjectKey(n).toLowerCase()] : [])));
}

async function checkWaste(
  userId: string,
  status: Status,
  now: number,
): Promise<{ found: Waste[]; read: string[] }> {
  const busy = await busyProjects(userId, status);
  const projects = (await getUserProjects(userId)).flatMap((p) => {
    const repo = busy.has(p.name.toLowerCase()) ? parseGithubRepo(p.gitUrl ?? "") : null;
    return repo ? [{ id: p.id, key: p.name, repo: `${repo.owner}/${repo.repo}` }] : [];
  });
  const token = projects.length > 0 ? await getGithubToken(userId) : null;
  if (!token) return { found: [], read: [] };
  const ask = githubAsk(token);
  const looked = await Promise.all(
    projects.slice(0, PROJECTS_MAX).map(async (project) => {
      try {
        const res = await ask(`${project.repo}/actions/runs?per_page=60`);
        if (!res.ok) return null;
        const runs = toCheckRuns(await res.json());
        const source = `project:${project.id}`;
        if (!runs.some((r) => r.status === "in_progress")) return { source, found: [] };
        const defaultBranch = await defaultBranchOf(ask, project.repo);
        return defaultBranch
          ? { source, found: wastedChecks({ project, runs, defaultBranch, now }) }
          : null;
      } catch {
        // Not read: what was raised before stays until a reading says otherwise.
        return null;
      }
    }),
  );
  const read = looked.flatMap((l) => (l ? [l] : []));
  return { found: read.flatMap((l) => l.found), read: read.map((l) => l.source) };
}

async function machineWaste(userId: string, status: Status, now: number): Promise<Waste[]> {
  const machine = status.machines.find((m) => m.channel === "local");
  if (!machine) return [];
  const waste = fullMachine({
    machine: {
      name: machine.name ?? "One of your computers",
      on: machine.on,
      load1: machine.load1,
      cores: machine.cores,
    },
    waiting: await startsCloudCouldTake(userId),
    now,
  });
  if (!waste) return [];
  // The person said Loki Cloud may take work over without being asked.
  const policy = await readSwitchPolicy(userId).catch(() => UNREAD_SWITCH_POLICY);
  if (
    maySwitchAutomatically(policy, { machine: "cloud" }) &&
    (await endWaste(userId, waste.act)).ok
  )
    return [];
  return [waste];
}

async function watchWaste(userId: string, now: number): Promise<void> {
  if (await isDemoUserId(userId)) return;
  const status = await readStatusOnce(userId);
  const [checks, machine, before] = await Promise.all([
    checkWaste(userId, status, now),
    machineWaste(userId, status, now).catch(() => null),
    listRecentAlertsOfType(userId, TYPE, new Date(now - REMEMBER_MS)),
  ]);
  const plan = planWasteAlerts({
    found: [...checks.found, ...(machine ?? [])],
    before,
    read: new Set([...checks.read, ...(machine ? ["machines"] : [])]),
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
      type: TYPE,
      severity: "warning",
      actionUrl: "/inbox",
      ...words(waste),
    });
}

const lastLook = new Map<string, number>();
/** From the heartbeat: at most once a minute per account, never throws. */
export function watchWasteSoon(userId: string, now = Date.now()): void {
  if (now - (lastLook.get(userId) ?? 0) < EVERY_MS) return;
  lastLook.set(userId, now);
  void watchWaste(userId, now).catch((e: unknown) =>
    console.error("[waste]", e instanceof Error ? e.message : e),
  );
}
