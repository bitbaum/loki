/**
 * Terminal context, loaded once for /api/terminal/context and
 * /api/terminal/status.
 */
import { launchProjects } from "@/lib/terminal/launch-projects";
import { isRuntimeAvailable } from "@/lib/runtime";
import { listAgentRegistry } from "@/lib/agent-registry";
import {
  buildSwitchableAgentCatalog,
  readLocalModelInventory,
  type AgentAvailabilityOverride,
  type AgentCatalog,
} from "@/lib/agent-catalog";
import { getUserProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { readAgentPreferences, resolveAgentConfig } from "@/lib/agent-preferences";
import { baseProjectKey } from "@/lib/run-tab";
import { readAiTools } from "@/lib/machines/ai-tools";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";
import { SWITCHABLE_AI_TOOLS } from "@/config/machines";
import type { BuilderChannel } from "@/lib/constants/statuses";
import type {
  TerminalContext,
  TerminalLaunchProject,
  TerminalTabContext,
} from "@/app/api/terminal/context/route";

export async function loadTerminalContext(
  userId: string,
  channel?: BuilderChannel,
): Promise<TerminalContext> {
  const [projects, snapshot, turnedOn] = await Promise.all([
    getUserProjects(userId).catch(() => []),
    getRuntimeSnapshot(userId, channel).catch(() => null),
    readAiTools(userId).catch(() => aiToolsFromSettings({})),
  ]);
  const preferences = readAgentPreferences();
  const agentConfig = resolveAgentConfig(preferences);

  const agentIds = listAgentRegistry().map((entry) => entry.id);
  const installedAgents = snapshot?.installedAgents ?? [];
  const availability: AgentAvailabilityOverride | undefined = isRuntimeAvailable()
    ? undefined
    : (Object.fromEntries(
        agentIds.map((agent) => [
          agent,
          installedAgents.length === 0 || installedAgents.includes(agent),
        ]),
      ) as AgentAvailabilityOverride);

  const catalog = buildSwitchableAgentCatalog(
    preferences.models,
    agentConfig.agent,
    availability,
    isRuntimeAvailable() ? await readLocalModelInventory() : (snapshot?.providerInventory ?? []),
  );
  const agents: AgentCatalog = {
    ...catalog,
    agents: catalog.agents.map((a) =>
      (SWITCHABLE_AI_TOOLS as readonly string[]).includes(a.id) &&
      !(turnedOn as readonly string[]).includes(a.id)
        ? {
            ...a,
            available: false,
            availabilityReason: `${a.label} is off. Turn it on in Compute.`,
          }
        : a,
    ),
  };

  const byName = new Map(projects.map((p) => [p.name.toLowerCase(), p]));
  const panes = snapshot?.panes ?? [];
  const projectForCwd = (cwd: string | undefined) =>
    cwd
      ? projects.find((p) => p.dirPath && (cwd === p.dirPath || cwd.startsWith(`${p.dirPath}/`)))
      : undefined;
  const tabs: TerminalTabContext[] = (snapshot?.openTabs ?? []).map((tab) => {
    const tabPanes = panes.filter((p) => p.tab.toLowerCase() === tab.toLowerCase());
    const project =
      byName.get(baseProjectKey(tab).toLowerCase()) ??
      tabPanes.map((p) => projectForCwd(p.cwd)).find(Boolean);
    const liveAgents = [
      ...new Set(tabPanes.map((p) => p.agentCli).filter((a): a is string => Boolean(a))),
    ];
    return {
      tab,
      dir: project?.dirPath ?? null,
      agentPref: project?.agentPref ?? null,
      projectName: project?.name ?? null,
      projectId: project?.id ?? null,
      liveAgents,
    };
  });

  const launchable: TerminalLaunchProject[] = launchProjects(projects).map((p) => ({
    name: p.name,
    dir: p.dirPath ?? null,
    agentPref: p.agentPref ?? null,
  }));

  const startable = launchProjects(projects).map((p) => ({
    name: p.name,
    agentPref: p.agentPref ?? null,
  }));

  return { agents, tabs, launchable, startable };
}
