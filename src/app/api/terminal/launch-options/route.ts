/**
 * GET /api/terminal/launch-options?channel=cloud|local&project=<name>
 *
 * Everything New session draws: machines with capacity, every session tool
 * with its true state, models from the machine report, and the recommended
 * machine / tool / Auto. Nothing here is a hardcoded tool or model list.
 */
import { sessionEngineOrder } from "@/lib/agents/launch-registry";
import { launchProjects } from "@/lib/terminal/launch-projects";
import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError } from "@/lib/api/route-helpers";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { z } from "@/lib/api/route-helpers";
import { getUserProjects } from "@/db/queries/user-projects";
import { isFleetInfrastructureAllowed, projectChannelLock } from "@/lib/execution-access";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import { loadSessionIndex } from "@/lib/session-index-load";
import {
  launchWorktrees,
  projectOpenSessions,
  type LaunchMachineId,
  type LaunchOptions,
} from "@/lib/agents/launch-options";
import { projectTitle } from "@/lib/project-display";
import { recommendLaunch } from "@/lib/agents/launch-recommend";

export const dynamic = "force-dynamic";

const Query = z.object({
  channel: z.enum(BUILDER_CHANNELS).optional(),
  project: z.string().trim().max(120).optional(),
});

export async function GET(req: Request) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);

  const url = new URL(req.url);
  const parsed = Query.safeParse({
    channel: url.searchParams.get("channel") ?? undefined,
    project: url.searchParams.get("project") ?? undefined,
  });
  const preferredChannel = (parsed.success ? parsed.data.channel : undefined) ?? null;
  const activeProject = parsed.success ? (parsed.data.project ?? null) : null;

  const [
    projects,
    { machines: reportedMachines, snapshots, engineOrder },
    ownerDefaults,
    sessions,
  ] = await Promise.all([
    getUserProjects(userId).catch(() => []),
    loadLaunchMachines(userId, { eachComputer: true }),
    isFleetInfrastructureAllowed(userId).catch(() => false),
    loadSessionIndex(userId).catch(() => []),
  ]);

  const allowedTools = new Set(sessionEngineOrder());
  const machines = reportedMachines.map((machine) => {
    const tools = machine.tools.filter((tool) => allowedTools.has(tool.id));
    return { ...machine, tools, readyTools: tools.filter((t) => t.startable).map((t) => t.label) };
  });
  const launchable = launchProjects(projects).map((p) => ({
    name: p.name,
    title: projectTitle({ name: p.name }),
    dir: p.dirPath ?? null,
    agentPref: p.agentPref ?? null,
    live: Boolean(p.liveUrl),
    onlyOn: projectChannelLock(p),
    computer: p.machinePref ?? null,
  }));
  const openTabs = machines.flatMap((m) => m.sessions);
  const projectViews = projectOpenSessions(launchable, openTabs);
  const recommended = recommendLaunch({
    machines,
    engineOrder,
    projects: projectViews,
    activeProject,
    preferredChannel: preferredChannel as LaunchMachineId | null,
  });

  const body: LaunchOptions = {
    machines,
    // By name, as they are read; the recommendation above keeps the person's order.
    projects: [...projectViews].sort((a, b) => projectTitle(a).localeCompare(projectTitle(b))),
    worktrees: launchWorktrees(
      sessions,
      snapshots.flatMap((s) =>
        (s.machine?.worktrees ?? []).map((w) => ({ ...w, machine: s.channel })),
      ),
      launchable.map((p) => p.name),
    ),
    engineOrder,
    ownerDefaults,
    firstSession: sessions.length === 0 && openTabs.length === 0,
    recommended,
  };
  return NextResponse.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });
}
