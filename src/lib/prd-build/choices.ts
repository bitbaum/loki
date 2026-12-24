/**
 * What the PRD watchdog may continue on, read from the one status model
 * (redesign PRD 7.10, item R12.3; 7.9 rule 5: "admission does not start a
 * session on a tool or model reported out").
 *
 * Pure. It answers two questions for a stalled PRD build:
 *
 *  - can the AI tool it ran on, on that machine, still take work? If that
 *    tool is reported out, resuming there again would only fail again;
 *  - which other AI tools that are signed in, on machines that take work,
 *    could continue it?
 *
 * What the status does not say is not turned into a no: a tool or a machine
 * that was not reported counts as usable, because "unknown" must not stop
 * work (lib/ai-usage/reading).
 */
import { DEFAULT_MACHINE_NAMES, machineNameFor } from "@/lib/machine-name";
import type { Status } from "@/lib/status/model";
import type { WatchdogAlternative } from "./watchdog";

export type WatchdogChoices = {
  currentUsable: boolean;
  /** Why not, in a few words; null while it is usable. */
  currentWhy: string | null;
  /** The others, usable first, in the order the machines and tools are listed. */
  alternatives: WatchdogAlternative[];
};

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export function choicesFromStatus(
  status: Pick<Status, "machines"> | null,
  current: {
    /** The tool's id or name, as the run recorded it. */
    aiTool: string;
    /** The machine's channel ("cloud", "local"). */
    channel: string;
  },
): WatchdogChoices {
  // No status at all: nothing is known, so nothing is refused and nothing offered.
  if (!status) return { currentUsable: true, currentWhy: null, alternatives: [] };

  let currentUsable = true;
  let currentWhy: string | null = null;
  const alternatives: WatchdogAlternative[] = [];
  for (const machine of status.machines) {
    const machineName = machine.name ?? machineNameFor(DEFAULT_MACHINE_NAMES, machine.channel);
    const here = machine.channel === current.channel;
    if (here && !machine.takesWork) {
      currentUsable = false;
      currentWhy = `${machineName} is not taking work`;
    }
    for (const tool of machine.aiTools ?? []) {
      const isCurrent = here && (same(tool.id, current.aiTool) || same(tool.name, current.aiTool));
      const out = tool.usage.state === "out";
      if (isCurrent) {
        if (tool.state !== "ready") {
          currentUsable = false;
          currentWhy = `${tool.name} is not signed in and working on ${machineName}`;
        } else if (out) {
          currentUsable = false;
          currentWhy = `${tool.name} is out for now`;
        }
        continue;
      }
      // Only a tool that is ready is somewhere work could go.
      if (tool.state !== "ready") continue;
      alternatives.push({
        aiTool: tool.name,
        model: null,
        effort: null,
        machine: machineName,
        usable: machine.takesWork && !out,
        usableAt: null,
      });
    }
  }
  alternatives.sort((a, b) => Number(b.usable) - Number(a.usable));
  return { currentUsable, currentWhy, alternatives };
}
