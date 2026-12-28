/**
 * The press on a waste alert (PRD compute-continuity R951, R957): stop the run,
 * move the waiting work, or send an AI tool to change the cause. The alert says which run; whose repository it is, is
 * read from the person's own project, never from the alert.
 */
import { getUserProject } from "@/db/queries/user-projects";
import { GITHUB_API_BASE } from "@/lib/github-api";
import { parseGithubRepo } from "@/lib/github-commits";
import { getGithubToken } from "@/lib/github-token";
import { dispatchToProjects } from "@/lib/multi-project-dispatch";
import { rerouteQueuedToCloud } from "@/lib/reroute-queue";
import type { WasteAct } from "./model";

type Stopped = { ok: true } | { ok: false; status: number; error: string };

const RECONNECT = "GitHub did not let Loki stop it. Connect GitHub again in Settings.";

export async function endWaste(userId: string, act: WasteAct): Promise<Stopped> {
  if (act.do === "move-starts") {
    const moved = await rerouteQueuedToCloud(userId, { commandIds: act.commandIds });
    if (!moved.ok) return moved;
    // Nothing left to move: they started, or were cancelled. That is an end too.
    return { ok: true };
  }
  if (act.do === "have-fixed") {
    // Beside what the project is doing now, never behind it or into it.
    const sent = await dispatchToProjects(
      { task: act.task, projects: [act.project], whenBusy: "lane", notifyOnClose: true },
      userId,
    );
    if (!sent.ok) return { ok: false, status: sent.status, error: sent.error };
    const one = sent.results[0];
    if (one?.ok) return { ok: true };
    return { ok: false, status: 502, error: one?.message ?? "It was not sent. Try again." };
  }
  const project = await getUserProject(act.projectId, userId);
  const repo = project ? parseGithubRepo(project.gitUrl ?? "") : null;
  if (!repo) return { ok: false, status: 404, error: "That project is no longer yours to change." };
  const token = await getGithubToken(userId);
  if (!token) return { ok: false, status: 409, error: RECONNECT };
  const res = await fetch(
    `${GITHUB_API_BASE}/repos/${repo.owner}/${repo.repo}/actions/runs/${act.runId}/cancel`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(10_000),
    },
  ).catch(() => null);
  // 409: it ended by itself a moment ago, which is what was asked for.
  if (res && (res.ok || res.status === 409)) return { ok: true };
  if (res && [401, 403, 404].includes(res.status))
    return { ok: false, status: 409, error: RECONNECT };
  return {
    ok: false,
    status: 502,
    error: "GitHub did not answer. It is still running: try again.",
  };
}
