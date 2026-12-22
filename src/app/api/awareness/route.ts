import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { loadSessionIndex } from "@/lib/session-index-load";
import { getUserProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { fact, pictureOf } from "@/lib/awareness/picture";
import { aiToolStatusOf } from "@/lib/status/model";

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
  const picture = pictureOf({
    now,
    projects: projects.map((p) => ({
      key: p.name,
      done: fact<string[]>(null, "PRD page", null, "Open the project's PRD for done and left."),
      left: fact<string[]>(null, "PRD page", null, "Open the project's PRD for done and left."),
    })),
    sessions: sessions.map((s) => ({
      id: s.id,
      project: s.projectKey,
      tool: s.provider,
      model: s.model,
      effort: s.effort ?? null,
      machine: s.machine,
      state: s.state,
      readAt: s.lastActivityAt ?? null,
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
        return {
          id: tool.id,
          machine: snap.channel,
          state: status.state,
          remaining: null,
          resetsAt: null,
          readAt: tool.probe?.at ?? snap.observedAt?.toISOString?.() ?? null,
          source: "runner inventory",
        };
      }),
    ),
    waiting: sessions
      .filter((s) => s.state === "queued" || s.activity?.stalled)
      .map((s) => `${s.projectKey}: ${s.activity?.stalled ? "stalled" : "queued"}`),
  });
  return NextResponse.json({ ok: true, picture });
}
