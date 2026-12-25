import type { MachineRow } from "@/db/queries/machines";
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

const FILLER = new Set(
  "a an the that which my our me i we want need build make please for of to with and by in on it some something would like".split(
    " ",
  ),
);

/** "A tool that sorts my invoices by month" → "tool sorts invoices". */
export function suggestedName(words: string): string {
  return words
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !FILLER.has(w))
    .slice(0, 3)
    .join(" ")
    .slice(0, 40);
}

/** What the AI tool is asked first. */
export function firstTask(words: string): string {
  return [
    words.trim(),
    "This is a new project and this folder is its place: it is empty. Build a first version that works, and keep it in git here. The person who asked may not write code: when it works, say in plain words what it does and how to open it.",
  ].join("\n\n");
}
