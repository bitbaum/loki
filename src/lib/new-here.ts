import type { MachineRow } from "@/db/schema/machines";
import { OWN_FOLDER_SINCE } from "@/lib/agent-execution/own-folder";
import { knownMachines } from "@/lib/machines/identity";
import { isServerMachine } from "@/lib/machines/names";
import { ORCHESTRATION_ADAPTER_IDS, type AdapterId } from "@/lib/orchestration/contract";
import { compareVersions } from "@/lib/prd/changes";

/** A person's computer, as somewhere to begin something new. */
export type NewHereComputer = {
  id: string;
  name: string;
  online: boolean;
  /** Its Loki Desktop makes the folder (agent-execution/own-folder). */
  current: boolean;
  /** The AI tool that would build it: installed, signed in and turned on. */
  tool: AdapterId | null;
};

const isAdapter = (id: string): id is AdapterId =>
  (ORCHESTRATION_ADAPTER_IDS as readonly string[]).includes(id);

/** The computers something can begin on, the ready ones first. Pure. */
export function newHereComputers(
  rows: readonly MachineRow[],
  toolsOn: readonly string[],
  now: number,
): NewHereComputer[] {
  const own = rows.filter((r) => r.channel === "local" && !isServerMachine(r));
  const ready = (c: NewHereComputer) => Number(c.online) + Number(c.current) + Number(!!c.tool);
  return knownMachines(own, now)
    .filter((m) => !m.legacy)
    .map((m): NewHereComputer => {
      const tools = own.find((r) => r.machineId === m.id)?.aiTools ?? [];
      const tool = tools.find(
        (t) =>
          t.installed &&
          !t.disabled &&
          t.auth !== "none" &&
          t.probe?.ok !== false &&
          toolsOn.includes(t.id) &&
          isAdapter(t.id),
      );
      return {
        id: m.id,
        name: m.name,
        online: m.online,
        current: compareVersions(m.runnerVersion ?? "0", OWN_FOLDER_SINCE) >= 0,
        tool: tool && isAdapter(tool.id) ? tool.id : null,
      };
    })
    .sort((a, b) => ready(b) - ready(a));
}
