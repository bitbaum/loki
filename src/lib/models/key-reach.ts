import { createHash } from "node:crypto";
import { vendorById, wireModelId, type OwnKeyConfig } from "@/config/model-vendors";
import { probeOwnKey } from "@/lib/models/probe";

/**
 * Which models a person's lab key can actually call, as the vendor says.
 *
 * Auto lists a lab key's models from OpenRouter's catalogue, and the
 * catalogue knows models a given key cannot reach: an Anthropic key was
 * offered Mythos 5.x and Opus 4.1, which its own `/models` never listed
 * (2026-12-07). A pick there is a refused call and a silent fall-through.
 * So Auto takes the catalogue's numbers but the VENDOR's list of names.
 *
 * Read once per key per half hour (a `/models` call spends nothing), bounded
 * at 3 s, and never fatal: a vendor that cannot be asked gives no entry, and
 * Auto then offers the catalogue as it did before.
 */
const TTL_MS = 30 * 60_000;
const PROBE_TIMEOUT_MS = 3_000;
const cache = new Map<string, { at: number; ids: ReadonlySet<string> | null }>();

/** Cache key per vendor and key — a hash, so no key sits in a map in the clear. */
function slot(config: Pick<OwnKeyConfig, "vendor" | "apiKey">): string {
  const digest = createHash("sha256").update(config.apiKey).digest("hex").slice(0, 16);
  return `${config.vendor}:${digest}`;
}

async function idsFor(
  config: Pick<OwnKeyConfig, "vendor" | "apiKey" | "baseUrl">,
  now: number,
): Promise<ReadonlySet<string> | null> {
  const k = slot(config);
  const hit = cache.get(k);
  if (hit && now - hit.at < TTL_MS) return hit.ids;
  const probe = await probeOwnKey(config, { timeoutMs: PROBE_TIMEOUT_MS }).catch(() => null);
  const ids =
    probe?.ok && probe.models.length > 0
      ? new Set(probe.models.map((m) => wireModelId(config.vendor, m)))
      : null;
  cache.set(k, { at: now, ids });
  return ids;
}

/** Vendor → the ids its key lists, for every lab key that answered. */
export async function keyReach(
  configs: ReadonlyArray<Pick<OwnKeyConfig, "vendor" | "apiKey" | "baseUrl">>,
  now = Date.now(),
): Promise<Map<string, ReadonlySet<string>>> {
  const labs = configs.filter((c) => vendorById(c.vendor)?.kind === "lab" && c.apiKey);
  const read = await Promise.all(labs.map(async (c) => [c.vendor, await idsFor(c, now)] as const));
  const out = new Map<string, ReadonlySet<string>>();
  for (const [vendor, ids] of read) if (ids) out.set(vendor, ids);
  return out;
}
