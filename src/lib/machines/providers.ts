export type ComputeServer = {
  id: string | number;
  name: string;
  place: string;
  cores: number | null;
  memoryGb: number | null;
  diskGb: number | null;
  state: "running" | "off" | "busy";
  monthlyEur?: number | null;
  monthlyPrice?: { amount: number; currency: string } | null;
  ipv4: string | null;
  gpus?: readonly { name: string; memoryGb: number | null }[];
};

export type ComputeProviderResult =
  { ok: true; servers: ComputeServer[] } | { ok: false; reason: "rejected" | "unreachable" };

export type ComputeProvider = {
  id: string;
  listServers(userId: string, credential: string): Promise<ComputeProviderResult>;
};

export function providerFor(providers: readonly ComputeProvider[], id: string): ComputeProvider {
  const provider = providers.find((candidate) => candidate.id === id);
  if (!provider) throw new Error(`Unknown compute provider: ${id}`);
  return provider;
}

export function serverSize(server: ComputeServer): string {
  return [
    server.cores != null ? `${server.cores} cores` : null,
    server.memoryGb != null ? `${server.memoryGb} GB memory` : null,
    server.diskGb != null ? `${server.diskGb} GB disk` : null,
    ...(server.gpus ?? []).map((gpu) =>
      gpu.memoryGb == null ? gpu.name : `${gpu.name} ${gpu.memoryGb} GB`,
    ),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function serverPrice(server: ComputeServer): string | null {
  if (server.monthlyPrice) {
    const { amount, currency } = server.monthlyPrice;
    try {
      return `${new Intl.NumberFormat("en", { style: "currency", currency }).format(amount)} a month`;
    } catch {
      return null;
    }
  }
  return server.monthlyEur == null ? null : `€${server.monthlyEur.toFixed(2)} a month`;
}
