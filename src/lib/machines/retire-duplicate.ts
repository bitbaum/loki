/**
 * A re-pair that minted a new id on the same hostname left the old row.
 * The names then grew a "2", and the old row stayed Off. Retire the other
 * rows of this account with that hostname.
 */
export function staleMachineIds(
  rows: readonly { machineId: string; name: string | null }[],
  hostname: string,
  keepId: string,
): string[] {
  const host = hostname.trim().toLowerCase();
  if (!host) return [];
  return rows
    .filter((row) => row.machineId !== keepId && (row.name ?? "").trim().toLowerCase() === host)
    .map((row) => row.machineId);
}
