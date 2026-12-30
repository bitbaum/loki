/**
 * An account's machines with every AI tool's true state, from their own
 * reports: what New session draws, and where a handoff can go (R89).
 */
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { getExecutionAccess } from "@/lib/execution-access";
import { readAiTools } from "@/lib/machines/ai-tools";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";
import { modelNews, modelTitle } from "@/lib/models/known-models";
import { modelsAsKnown } from "@/lib/models/store-catalog";
import { buildLaunchMachine } from "@/lib/agents/launch-options";
import { withEachComputer } from "@/lib/agents/launch-computers";
import { listMachines } from "@/db/queries/machines";
import { ranOnName } from "@/lib/machine-name";
import { currentRows } from "@/lib/machines/identity";
import { parseProviderOrder } from "@/lib/provider-switch";
import { sessionEngineOrder } from "@/lib/agents/launch-registry";
import { namesOfMachines } from "@/lib/machines/names";

export async function loadLaunchMachines(
  userId: string,
  /** `eachComputer`: a person's computers one by one, not as one "local". */
  { eachComputer = false }: { eachComputer?: boolean } = {},
) {
  const [snapshots, presence, access, turnedOn, prefs, rows] = await Promise.all([
    getRuntimeSnapshots(userId).catch(() => []),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    getExecutionAccess(userId).catch(() => null),
    readAiTools(userId).catch(() => aiToolsFromSettings({})),
    getUserPreferences(userId).catch(() => null),
    listMachines(userId).catch(() => []),
  ]);
  const names = namesOfMachines(currentRows(rows, Date.now()));
  const timeZone = getActiveTimezone(prefs);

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
        name:
          ranOnName(names, {
            channel: id,
            hostname: snap?.machine?.hostname,
            computer: snap?.machine?.capacity?.machine_id,
          }) ?? undefined,
        turnedOn,
        timeZone,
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
        name: names.cloud,
        turnedOn,
      }),
    );
  }

  if (eachComputer) {
    const own = snapshots.find((s) => s.channel === "local")?.machine;
    machines.splice(
      0,
      machines.length,
      ...withEachComputer(machines, rows, {
        turnedOn,
        timeZone,
        reported: { hostname: own?.hostname ?? null, id: own?.capacity?.machine_id },
      }),
    );
  }

  // "new" beside a model the labs have only just brought out.
  const known = await modelsAsKnown().catch(() => []);
  for (const machine of machines)
    for (const tool of machine.tools) {
      tool.modelNames = Object.fromEntries(tool.models.map((id) => [id, modelTitle(id, known)]));
      tool.modelNews = Object.fromEntries(
        tool.models.flatMap((id) => {
          const news = modelNews(id, known);
          return news ? [[id, news]] : [];
        }),
      );
    }

  return {
    machines,
    snapshots,
    engineOrder: sessionEngineOrder(parseProviderOrder(prefs?.agentOrder)),
  };
}
