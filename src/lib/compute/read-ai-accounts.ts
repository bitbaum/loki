/** Reads what lib/compute/ai-accounts puts together (R132). Server only. */
import { getOwnModels } from "@/db/queries/user-model-keys";
import { ownUsageByVendor } from "@/db/queries/own-model-usage";
import { balanceOf } from "@/lib/ai/vendor-balance";
import { readStatusOnce } from "@/lib/status/read";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { aiAccounts, type AiAccount } from "./ai-accounts";

export async function readAiAccounts(userId: string, timeZone?: string): Promise<AiAccount[]> {
  const [reports, status, keys, usage] = await Promise.all([
    getRuntimeSnapshots(userId),
    readStatusOnce(userId).catch(() => null),
    getOwnModels(userId).catch(() => []),
    ownUsageByVendor(userId).catch(() => []),
  ]);
  const nameOf = (channel: string) =>
    status?.machines.find((m) => m.channel === channel)?.name ?? "your computer";
  const balances = Object.fromEntries(
    (
      await Promise.all(
        keys.map(async (k) => [k.vendor, await balanceOf(k.vendor, k.apiKey)] as const),
      )
    ).filter(([, lines]) => lines !== undefined),
  ) as Record<string, string[] | null>;
  return aiAccounts({
    tools: reports.flatMap((r) =>
      (r.providerInventory ?? []).map((t) => ({
        id: t.id,
        label: t.label,
        auth: t.auth,
        ...(t.plan ? { plan: t.plan } : {}),
        limits: t.limits ?? null,
        machine: nameOf(r.channel),
      })),
    ),
    vendors: keys.map((k) => k.vendor),
    balances,
    usage,
    now: Date.now(),
    timeZone,
  });
}
