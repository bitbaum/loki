import { listMachines } from "@/db/queries/machines";
import type { MachineNames } from "@/lib/machine-name";
import { currentRows } from "@/lib/machines/identity";
import { namesOfMachines } from "@/lib/machines/names";

/** What an account's machines are called, each by its own id. */
export async function loadMachineNames(userId: string): Promise<Required<MachineNames>> {
  const rows = await listMachines(userId).catch(() => []);
  return namesOfMachines(currentRows(rows, Date.now()));
}
