/**
 * GET /api/terminal/launch-options?channel=cloud|local&project=<name>
 *
 * Everything New session draws: machines with capacity, every session tool
 * with its true state, models from the machine report, and the recommended
 * machine / tool / Auto. Nothing here is a hardcoded tool or model list.
 */
import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError } from "@/lib/api/route-helpers";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { z } from "@/lib/api/route-helpers";
import { getUserProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { getExecutionAccess, isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { loadSessionIndex } from "@/lib/session-index-load";
import { readAiTools } from "@/lib/machines/ai-tools";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";
import {
  buildLaunchMachine,
  launchWorktrees,
  projectOpenSessions,
  recommendLaunch,
  type LaunchMachineId,
  type LaunchOptions,
} from "@/lib/agents/launch-options";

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

  const [projects, snapshots, presence, access, turnedOn, ownerDefaults, sessions] =
    await Promise.all([
      getUserProjects(userId).catch(() => []),
      getRuntimeSnapshots(userId).catch(() => []),
      getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
      getExecutionAccess(userId).catch(() => null),
      readAiTools(userId).catch(() => aiToolsFromSettings({})),
      isFleetInfrastructureAllowed(userId).catch(() => false),
      loadSessionIndex(userId).catch(() => []),
    ]);

  const cloudAllowed = access?.cloudBuilderAllowed === true;
  const machines = (["cloud", "local"] as const)
    .map((id) => {
      if (id === "cloud" && !cloudAllowed && !snapshots.some((s) => s.channel === "cloud")) {
        return null;
      }
      if (id === "local" && !snapshots.some((s) => s.channel === "local") && !presence.local) {
        return null;
      }
      const snap = snapshots.find((s) => s.channel === id) ?? null;
      return buildLaunchMachine({
        id,
        snapshot: snap
          ? {
              channel: id,
              observedAt: snap.observedAt,
              providerInventory: snap.providerInventory,
              openTabs: snap.openTabs,
              machine: snap.machine,
              panes: snap.panes,
            }
          : null,
        connected: id === "cloud" ? presence.cloud : presence.local,
        allowed: id === "cloud" ? cloudAllowed : true,
        turnedOn,
      });
    })
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  if (machines.length === 0 && cloudAllowed) {
    machines.push(
      buildLaunchMachine({
        id: "cloud",
        snapshot: null,
        connected: presence.cloud,
        allowed: true,
        turnedOn,
      }),
    );
  }

  const launchable = projects
    .filter((p) => p.dirPath)
    .map((p) => ({
      name: p.name,
      title: p.name,
      dir: p.dirPath!,
      agentPref: p.agentPref ?? null,
      live: Boolean(p.liveUrl),
    }));
  const openTabs = machines.flatMap((m) => m.sessions);
  const projectViews = projectOpenSessions(launchable, openTabs);
  const recommended = recommendLaunch({
    machines,
    projects: projectViews,
    activeProject,
    preferredChannel: preferredChannel as LaunchMachineId | null,
  });

  const body: LaunchOptions = {
    machines,
    projects: projectViews,
    worktrees: launchWorktrees(
      sessions,
      snapshots.flatMap((s) =>
        (s.machine?.worktrees ?? []).map((w) => ({ ...w, machine: s.channel })),
      ),
      launchable.map((p) => p.name),
    ),
    ownerDefaults,
    firstSession: sessions.length === 0 && openTabs.length === 0,
    recommended,
  };
  return NextResponse.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });
}
