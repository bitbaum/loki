/** Reads what lib/compute/ai-accounts puts together (R132). Server only. */
import { readBalance } from "@bitbaum/ai-kit/market";
import { getOwnModels } from "@/db/queries/user-model-keys";
import { ownUsageByVendor } from "@/db/queries/own-model-usage";
import { readStatusOnce } from "@/lib/status/read";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { listMachines } from "@/db/queries/machines";
import { lokiAccounts, type LokiAccount } from "./ai-accounts";

export async function readAiAccounts(userId: string, timeZone?: string): Promise<LokiAccount[]> {
  const [reports, machineRows, status, keys, usage] = await Promise.all([
    getRuntimeSnapshots(userId),
    listMachines(userId).catch(() => []),
    readStatusOnce(userId).catch(() => null),
    getOwnModels(userId).catch(() => []),
    ownUsageByVendor(userId).catch(() => []),
  ]);
  const nameOf = (channel: string) =>
    status?.machines.find((m) => m.channel === channel)?.name ?? "your computer";
  const balances = Object.fromEntries(
    await Promise.all(
      keys.map(async (k) => [k.vendor, await readBalance(k.vendor, k.apiKey)] as const),
    ),
  );
  const seenMachines = new Set<string>();
  const snapshotTools = reports.flatMap((r) => {
    const mName = nameOf(r.channel);
    seenMachines.add(mName.toLowerCase());
    return (r.providerInventory ?? []).map((t) => ({
      id: t.id,
      label: t.label,
      auth: t.auth,
      ...(t.plan ? { plan: t.plan } : {}),
      limits: t.limits ?? null,
      machine: mName,
    }));
  });
  const extraMachineTools = machineRows
    .filter((row) => row.channel === "local" && row.aiTools?.length)
    .flatMap((row) => {
      const mName = row.displayName ?? row.name ?? "Another computer";
      if (seenMachines.has(mName.toLowerCase())) return [];
      seenMachines.add(mName.toLowerCase());
      return (row.aiTools ?? []).map((t) => ({
        id: t.id,
        label: t.label,
        auth: t.auth,
        ...(t.plan ? { plan: t.plan } : {}),
        limits: t.limits ?? null,
        machine: mName,
      }));
    });
  return lokiAccounts({
    tools: [...snapshotTools, ...extraMachineTools],
    keys: keys.map((k) => k.vendor),
    balances,
    usage,
    now: Date.now(),
    timeZone,
  });
}
