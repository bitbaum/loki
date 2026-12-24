"use client";

import { useStatus } from "@/hooks/use-status";
import { machineNamesFrom, type MachineNames } from "@/lib/machine-name";

/** Each machine's name, from the one status model (redesign PRD 2.2). */
export function useMachineNames(): MachineNames {
  const { status } = useStatus();
  return status?.names ?? machineNamesFrom(status?.machines);
}
