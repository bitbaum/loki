/**
 * Which agent token last reported as a machine. A remote host must be that
 * credential: an ordinary account token, or a cookie, cannot act as the host.
 */
import { APP_SLUG } from "@/config/brand";

type Seen = { tokenId: string; at: number };

const KEY = `$$${APP_SLUG}_remote_host_cred`;
const g = globalThis as Record<string, unknown>;
if (!g[KEY]) g[KEY] = new Map<string, Seen>();
const seen = g[KEY] as Map<string, Seen>;

const idOf = (userId: string, machineId: string) => `${userId}:${machineId}`;

export function rememberHostCredential(userId: string, machineId: string, tokenId: string): void {
  seen.set(idOf(userId, machineId), { tokenId, at: Date.now() });
}

export function hostCredentialOf(userId: string, machineId: string): string | null {
  return seen.get(idOf(userId, machineId))?.tokenId ?? null;
}

export function resetHostCredentials(): void {
  seen.clear();
}
