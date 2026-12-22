import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { loadSessionIndex } from "@/lib/session-index-load";
import { getUserProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { fact, pictureOf } from "@/lib/awareness/picture";
import { aiToolStatusOf } from "@/lib/status/model";
import { loadPrdPage } from "@/lib/prd/load";
import { toolQuotaOf } from "@/lib/agents/tool-limits";
import { readLocalPrd } from "@/lib/prd/local-checkout";
import { githubRepoPath } from "@/lib/register/repo-records";
import { toolCapacityOf, toolStateLabel } from "@/lib/tool-state-label";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = new Date();
  const [projects, sessions, snapshots] = await Promise.all([
    getUserProjects(userId).catch(() => []),
    loadSessionIndex(userId).catch(() => []),
    getRuntimeSnapshots(userId).catch(() => []),
  ]);
  const projectFacts = await Promise.all(
    projects.map(async (p) => {
      if (!p.gitUrl) {
        return {
          key: p.name,
          done: fact<string[]>(null, "PRD page", null, "This project has no repository."),
          left: fact<string[]>(null, "PRD page", null, "This project has no repository."),
        };
      }
      const page = await loadPrdPage({ gitUrl: p.gitUrl }).catch(() => null);
      if (!page || page.state !== "ready") {
        const repo = githubRepoPath(p.gitUrl)?.split("/")[1] ?? p.slug ?? p.name;
        const local = readLocalPrd(repo);
        if (local.ok) {
          return {
            key: p.name,
            done: fact<string[]>(
              null,
              local.path,
              now.toISOString(),
              "The PRD file was read from the project checkout. Merged work was not checked for this copy.",
            ),
            left: fact(local.left, local.path, now.toISOString(), ""),
          };
        }
        const why =
          page?.state === "no-prd"
            ? "This project has no PRD in its repository."
            : page?.state === "file-unreadable"
              ? page.looked
              : local.why;
        return {
          key: p.name,
          done: fact<string[]>(null, "PRD page", now.toISOString(), why),
          left: fact<string[]>(null, "PRD page", now.toISOString(), why),
        };
      }
      const items = page.data.phases.flatMap((phase) => phase.items);
      // Each item is in one of the two: built is done, though not yet proven
      // live. It used to be counted in both.
      const isDone = (status: string) =>
        status === "live" || status === "verified" || status === "built";
      const done = items.filter((item) => isDone(item.status)).map((item) => item.id);
      const left = items.filter((item) => !isDone(item.status)).map((item) => item.id);
      return {
        key: p.name,
        done: fact(done, "merged PRs and /api/health", page.data.readAt, ""),
        left: fact(left, "PRD items not yet verified", page.data.readAt, ""),
      };
    }),
  );
  const picture = pictureOf({
    now,
    projects: projectFacts,
    sessions: sessions.map((s) => ({
      id: s.id,
      project: s.projectKey || "No project",
      tool: s.provider,
      model: s.model,
      effort: s.effort ?? null,
      machine: s.machine,
      state: s.activity?.stalled ? "stalled" : s.state,
      readAt: s.lastActivityAt ?? null,
      title: s.title,
      folder: s.folder,
      outside: !s.tab,
    })),
    tools: snapshots.flatMap((snap) =>
      (snap.providerInventory ?? []).map((tool) => {
        const status = aiToolStatusOf({
          id: tool.id,
          label: tool.label,
          installed: tool.installed,
          auth: tool.auth,
          healthy: tool.healthy,
          disabled: tool.disabled,
          probe: tool.probe,
        });
        const quota = toolQuotaOf(tool, now.getTime());
        const capacity = toolCapacityOf({ remaining: quota.remaining, out: quota.out });
        return {
          id: tool.id,
          machine: snap.channel,
          state: toolStateLabel(capacity === "unknown" ? status.state : capacity),
          remaining: quota.remaining,
          resetsAt: quota.resetsAt ? new Date(quota.resetsAt).toISOString() : null,
          readAt: tool.limits?.readAt ?? tool.probe?.at ?? snap.observedAt?.toISOString?.() ?? null,
          source: quota.source,
        };
      }),
    ),
    waiting: sessions
      .filter((s) => s.state === "queued" || s.state === "waiting" || s.activity?.stalled)
      .map((s) =>
        s.activity?.stalled
          ? `${s.projectKey}: stalled${s.activity.lastAction ? ` (${s.activity.lastAction})` : ""}`
          : s.state === "waiting"
            ? `${s.projectKey}: waiting for your answer`
            : `${s.projectKey}: queued`,
      ),
  });
  return NextResponse.json({ ok: true, picture });
}
