/**
 * The account's own machines, as a compute provider. Hetzner is one
 * provider among others (R85 finding 16): a laptop or a registered server
 * is listed the same way, from the machines table the heartbeat writes.
 */
import type { ComputeProvider, ComputeServer } from "./providers";

export type OwnMachineFact = {
  id: string;
  name: string;
  place: string;
  cores: number | null;
  memoryGb: number | null;
  diskGb: number | null;
  online: boolean;
};

export function ownMachineServers(rows: readonly OwnMachineFact[]): ComputeServer[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    place: row.place,
    cores: row.cores,
    memoryGb: row.memoryGb,
    diskGb: row.diskGb,
    state: row.online ? "running" : "off",
    ipv4: null,
  }));
}

export function ownMachinesProvider(
  load: (userId: string) => Promise<OwnMachineFact[]>,
): ComputeProvider {
  return {
    id: "own",
    async listServers(userId) {
      try {
        return { ok: true, servers: ownMachineServers(await load(userId)) };
      } catch {
        return { ok: false, reason: "unreachable" };
      }
    },
  };
}
