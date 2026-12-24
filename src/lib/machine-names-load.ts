import { listMachines } from "@/db/queries/machines";
import { machineNamesFrom, type MachineNames } from "@/lib/machine-name";

/** What an account's machines are called; the one heard from last names "local". */
export async function loadMachineNames(userId: string): Promise<MachineNames> {
  const rows = await listMachines(userId).catch(() => []);
  return machineNamesFrom(rows.filter((m) => m.name?.trim()));
}
