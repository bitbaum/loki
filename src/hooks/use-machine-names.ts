"use client";

import { useStatus } from "@/hooks/use-status";
import { machineNamesFrom, type MachineNames } from "@/lib/machine-name";

/** Each machine's own name, from the one status model (redesign PRD 2.2). */
export function useMachineNames(): MachineNames {
  const { status } = useStatus();
  return machineNamesFrom(status?.machines);
}
