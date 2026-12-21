/**
 * A person's own Hetzner servers, read with the read-only key they gave Loki
 * (db/schema/hetzner-keys). Loki only ever reads: GET /v1/servers.
 *
 * What leaves this file is what a person understands — a place, a size, on or
 * off, a monthly price — never Hetzner's own codes (fsn1, cpx31, "starting").
 */
import { HETZNER_LIST_TTL_MS, HETZNER_PLACES } from "@/config/machines";
import type { ComputeProvider, ComputeServer } from "./providers";
export { serverSize, serverPrice } from "./providers";

const API = "https://api.hetzner.cloud/v1";

export type HetznerServer = ComputeServer & { id: number };

export type HetznerList =
  { ok: true; servers: HetznerServer[] } | { ok: false; reason: "rejected" | "unreachable" };

type RawServer = {
  id: number;
  name: string;
  status: string;
  public_net?: { ipv4?: { ip?: string } | null } | null;
  primary_disk_size?: number;
  server_type?: {
    cores?: number;
    memory?: number;
    disk?: number;
    prices?: { location: string; price_monthly?: { gross?: string } }[];
  };
  datacenter?: { location?: { name?: string; city?: string; country?: string } };
  /** Newer answers carry the place on the server itself. */
  location?: { name?: string; city?: string; country?: string };
};

function stateOf(status: string): HetznerServer["state"] {
  if (status === "running") return "running";
  if (status === "off") return "off";
  return "busy";
}

/** One server, in a person's words. Exported for its test. */
export function toServer(raw: RawServer): HetznerServer {
  const loc = raw.location ?? raw.datacenter?.location;
  const place =
    (loc?.name && HETZNER_PLACES[loc.name]) ||
    [loc?.city, loc?.country].filter(Boolean).join(", ") ||
    "Unknown place";
  const price = raw.server_type?.prices?.find((p) => p.location === loc?.name)?.price_monthly
    ?.gross;
  const monthly = price != null ? Number(price) : NaN;
  return {
    id: raw.id,
    name: raw.name,
    place,
    cores: raw.server_type?.cores ?? null,
    memoryGb: raw.server_type?.memory ?? null,
    diskGb: raw.primary_disk_size ?? raw.server_type?.disk ?? null,
    state: stateOf(raw.status),
    monthlyEur: Number.isFinite(monthly) ? Math.round(monthly * 100) / 100 : null,
    ipv4: raw.public_net?.ipv4?.ip ?? null,
  };
}

/** Every server the key reaches (one Hetzner project), all pages. */
export async function listHetznerServers(
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<HetznerList> {
  const servers: HetznerServer[] = [];
  try {
    for (let page = 1; page <= 20; page++) {
      const res = await fetchImpl(`${API}/servers?per_page=50&page=${page}`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) return { ok: false, reason: "rejected" };
      if (!res.ok) return { ok: false, reason: "unreachable" };
      const body = (await res.json()) as {
        servers?: RawServer[];
        meta?: { pagination?: { next_page?: number | null } };
      };
      servers.push(...(body.servers ?? []).map(toServer));
      if (!body.meta?.pagination?.next_page) break;
    }
  } catch {
    return { ok: false, reason: "unreachable" };
  }
  return { ok: true, servers: servers.sort((a, b) => a.name.localeCompare(b.name)) };
}

// Per account, briefly: the page polls, Hetzner rate-limits.
const cache = new Map<string, { at: number; list: HetznerList }>();

export async function hetznerServersFor(userId: string, key: string): Promise<HetznerList> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < HETZNER_LIST_TTL_MS) return hit.list;
  const list = await listHetznerServers(key);
  cache.set(userId, { at: Date.now(), list });
  return list;
}

/** A new or removed key must not show the old key's servers. */
export function forgetHetznerServers(userId: string): void {
  cache.delete(userId);
}

export const hetznerProvider: ComputeProvider = {
  id: "hetzner",
  listServers: hetznerServersFor,
};
