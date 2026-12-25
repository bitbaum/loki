/** What this person has connected, by name, for "Is that everything?". Pure. */
import type { MachinesResponse } from "@/app/api/machines/route";
import { rentedOnly } from "@/lib/machines/own-servers";

export type ComputeFound = {
  computers: string[];
  servers: string[];
  ai: string[];
  /** Changes when something is added or goes, so the question comes back. */
  mark: string;
};

export function computeFound(view: MachinesResponse): ComputeFound {
  const own = [view.computer, ...(view.others ?? [])].flatMap((m) => (m ? [m] : []));
  const rented = rentedOnly(view);
  const computers = own.filter((m) => !m.server);
  const servers = own.filter((m) => m.server);
  const ai = [
    ...new Set(
      own.flatMap((m) => m.tools.filter((t) => t.on && t.tone === "positive").map((t) => t.label)),
    ),
  ].sort();
  return {
    computers: computers.map((m) => m.name),
    servers: [...servers.map((m) => m.name), ...rented.map((s) => s.name)],
    ai,
    mark:
      [...own.map((m) => m.about.key), ...rented.map((s) => s.key), ...ai].sort().join("|") ||
      "none",
  };
}
