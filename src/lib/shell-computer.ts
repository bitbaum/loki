import { listMachines } from "@/db/queries/machines";
import { MACHINE_ONLINE_MS } from "@/lib/machines/identity";

/** A sibling computer's heartbeat must never authorize or redirect a shell. */
export async function shellComputerOnline(userId: string, machineId: string) {
  const rows = await listMachines(userId).catch(() => []);
  return rows.some(
    (row) =>
      row.channel === "local" &&
      row.machineId === machineId &&
      Date.now() - row.lastSeenAt.getTime() <= MACHINE_ONLINE_MS,
  );
}
