/** The live picture of one account (R92), read now from its own records. */
import { loadSessionIndex } from "@/lib/session-index-load";
import { keptChangesOf } from "@/db/queries/prd-item-revisions";
import { getUserProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { fact, isLiveWork, pictureOf, type AwarenessPicture } from "@/lib/awareness/picture";
import { aiToolStatusOf } from "@/lib/status/model";
import { buildReaderFor } from "@/lib/prd/build-evidence";
import { loadPrdPage } from "@/lib/prd/load";
import { toolQuotaOf } from "@/lib/agents/tool-limits";
import { readLocalPrd } from "@/lib/prd/local-checkout";
import { githubRepoPath } from "@/lib/register/repo-records";
import { toolCapacityOf, toolStateLabel } from "@/lib/tool-state-label";

export async function loadPicture(userId: string, now = new Date()): Promise<AwarenessPicture> {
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
      const page = await loadPrdPage({
        gitUrl: p.gitUrl,
        keptFor: keptChangesOf(userId, p.gitUrl),
        build: buildReaderFor(userId, p.gitUrl, p.liveUrl),
      }).catch(() => null);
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
      const next = items.find((item) => item.id === page.data.nextItemId);
      return {
        key: p.name,
        href: p.entityProjectId ? `/projects/${p.entityProjectId}#prd` : null,
        next: next ? { id: next.id, title: next.title } : null,
        done: fact(done, "merged PRs and /api/health", page.data.readAt, ""),
        left: fact(left, "PRD items not yet verified", page.data.readAt, ""),
      };
    }),
  );
  return pictureOf({
    now,
    projects: projectFacts,
    // A start that still waits is told under `waiting`, not as a session.
    // Ended sessions are not live work and never wait for an answer (R74).
    sessions: sessions.filter(isLiveWork).map((s) => ({
      id: s.id,
      project: s.projectKey || "No project",
      tool: s.provider,
      model: s.model,
      effort: s.effort ?? null,
      machine: s.machine,
      href: s.openUrl,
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
      .filter(
        (s) =>
          (s.liveness === "live_pty" || s.liveness === "waiting_start") &&
          (s.state === "queued" || s.state === "waiting" || s.activity?.stalled),
      )
      .map((s) => {
        const name =
          s.title?.trim() ||
          (s.projectKey && !/^[0-9a-f-]{36}$/i.test(s.projectKey) ? s.projectKey : "A session");
        return s.activity?.stalled
          ? `${name}: stalled${s.activity.lastAction ? ` (${s.activity.lastAction})` : ""}`
          : s.state === "waiting"
            ? `${name}: waiting for your answer`
            : `${name}: queued`;
      }),
  });
}
