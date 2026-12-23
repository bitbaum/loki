/** How many servers Compute lists: Loki Cloud is one of the rented ones when
 *  Hetzner lists it, and counts once (R75). */
export function serverCount(data: {
  loki: unknown;
  servers:
    | { connected: false }
    | { connected: true; ok: boolean; list?: ReadonlyArray<{ usedByLoki: boolean }> };
}): number {
  const rented = data.servers.connected && data.servers.ok ? (data.servers.list ?? []) : [];
  return data.loki ? 1 + rented.filter((s) => !s.usedByLoki).length : rented.length;
}
