import {
  CUSTOM_VENDOR_ID,
  VENDORS,
  vendorById,
  type OwnKeyConfig,
  type VendorId,
} from "@/config/model-vendors";
import { candidatesFor, lockedFor, suggestFrom, type LockedModel } from "@/lib/models/candidates";
import { getOwnModels, listOwnModels } from "@/db/queries/user-model-keys";
import { listTierOverrides } from "@/db/queries/user-model-tiers";
import { getUserPreferences } from "@/db/queries/user-preferences";
import {
  autoPicks,
  chainFor,
  resolvePicks,
  stanceLines,
  tierFor,
  type TierPick,
  type Stance,
} from "@/lib/models/auto-picks";
import { difficultyOf, type DifficultyVerdict } from "@/lib/models/difficulty";
import { fetchStoreCatalog, type ModelTier } from "@/lib/models/store-catalog";
import { keyReach } from "@/lib/models/key-reach";

/**
 * Auto, assembled: the person's keys + the catalogue → what each key can
 * reach → the three picks (theirs where they chose) → for one turn, the
 * links to walk. The rules are in auto-picks.ts and difficulty.ts (pure);
 * this file is the plumbing that feeds them from the database and the cache.
 */

export type RoutingView = {
  stance: Stance;
  /** Empty when the person holds no key: Auto then means the free pool. */
  picks: Array<TierPick & { chosenBy: "auto" | "user"; name: string }>;
  /** Per tier, what the person may choose instead (their keys' reach), best value first. */
  candidates: Array<{
    vendor: VendorId;
    model: string;
    name: string;
    index: number | null;
    inPerM: number | null;
    outPerM: number | null;
    tier: ModelTier;
  }>;
  keys: Array<{ vendor: VendorId; model: string; label: string | null }>;
  /** Per stance, where its hard turns land and roughly what one costs, for these keys. */
  stanceLines: Partial<Record<Stance, string>>;
  /** When the catalogue the prices and index come from was last read; null when it never was. */
  catalogReadAt: number | null;
  /** What the keys do not reach, and what would unlock it (candidates.ts lockedFor). */
  locked: LockedModel[];
};

/** Everything the settings block and the store strip show. */
export async function routingFor(userId: string): Promise<RoutingView> {
  const [keys, prefs, overrides, catalog, reach] = await Promise.all([
    listOwnModels(userId).catch(() => []),
    getUserPreferences(userId),
    listTierOverrides(userId).catch(() => []),
    fetchStoreCatalog(),
    getOwnModels(userId)
      .then((configs) => keyReach(configs))
      .catch(() => new Map<string, ReadonlySet<string>>()),
  ]);
  const candidates = candidatesFor(keys, catalog?.models ?? [], reach);
  const held = new Set(keys.map((k) => k.vendor));
  const valid = overrides.filter((o) => held.has(o.vendor));
  const picks = resolvePicks(autoPicks(candidates), valid).map((p) => ({
    ...p,
    name: candidates.find((c) => c.vendor === p.vendor && c.model === p.model)?.name ?? p.model,
  }));
  return {
    stance: prefs.modelStance,
    picks,
    candidates: candidates
      .map((c) => ({
        vendor: c.vendor,
        model: c.model,
        name: c.name,
        index: c.index,
        inPerM: c.inPerM,
        outPerM: c.outPerM,
        tier: c.tier,
      }))
      .sort((a, b) => (b.index ?? -1) - (a.index ?? -1) || a.name.localeCompare(b.name))
      .slice(0, 120),
    keys: keys.map((k) => ({ vendor: k.vendor, model: k.model, label: k.label })),
    stanceLines: stanceLines(picks, candidates),
    catalogReadAt: catalog?.fetchedAt ?? null,
    locked: lockedFor(
      keys,
      catalog?.models ?? [],
      reach,
      VENDORS.filter((v) => v.kind === "lab").map((v) => ({ id: v.id, label: v.label })),
    ),
  };
}

export type TurnRoute = {
  difficulty: DifficultyVerdict;
  tier: ModelTier;
  stance: Stance;
  links: Array<{ vendor: VendorId; model: string }>;
};

/**
 * The links for one turn on the person's own keys, in walk order. Null when
 * Auto has nothing to decide with (no catalogue yet, or every key is a host
 * or endpoint with one stored model) — the caller then walks the keys as
 * stored, which is what Auto meant before this existed.
 */
export async function routeTurn(
  userId: string,
  configs: readonly OwnKeyConfig[],
  message: string,
  history: ReadonlyArray<{ role: string; content: string }>,
): Promise<TurnRoute | null> {
  const [prefs, overrides, catalog, reach] = await Promise.all([
    getUserPreferences(userId).catch(() => null),
    listTierOverrides(userId).catch(() => []),
    fetchStoreCatalog().catch(() => null),
    keyReach(configs).catch(() => new Map<string, ReadonlySet<string>>()),
  ]);
  if (!catalog) return null;
  const stance = prefs?.modelStance ?? "balanced";
  const candidates = candidatesFor(configs, catalog.models, reach);
  if (!candidates.some((c) => c.index !== null)) return null;
  const held = new Set(configs.map((c) => c.vendor));
  const picks = resolvePicks(
    autoPicks(candidates),
    overrides.filter((o) => held.has(o.vendor)),
  );
  const difficulty = difficultyOf(message, history);
  const tier = tierFor(stance, difficulty.level);
  const links = chainFor(
    tier,
    picks,
    configs.map((c) => ({ vendor: c.vendor, model: c.model })),
  );
  return { difficulty, tier, stance, links };
}

/** "Auto · balanced — light turns on Kimi K3, heavy ones on Claude Fable 5.1", or null without keys. */
export function autoSummary(view: Pick<RoutingView, "stance" | "picks">): string | null {
  if (view.picks.length === 0) return null;
  const by = (tier: ModelTier) => view.picks.find((p) => p.tier === tier)?.name;
  const light = by("economy");
  const heavy = by(view.stance === "thrifty" ? "standard" : "frontier");
  if (!light || !heavy) return null;
  return light === heavy
    ? `Auto · ${view.stance} — every turn on ${light}`
    : `Auto · ${view.stance} — light turns on ${light}, heavy ones on ${heavy}`;
}

/**
 * The model to preselect when a key is pasted: the one Auto would give most
 * turns (its standard pick), among what the key listed. The form preselected
 * the STRONGEST, so an Anthropic key arrived on Opus and read as "this key is
 * Opus" (2026-12-07). Null without a catalogue or a match: the caller keeps
 * the probe's own suggestion.
 */
export async function suggestedModel(
  vendor: VendorId,
  listed: readonly string[],
): Promise<{ model: string; why: string } | null> {
  if (listed.length === 0 || vendorById(vendor)?.kind !== "lab") return null;
  const catalog = await fetchStoreCatalog().catch(() => null);
  return catalog ? suggestFrom(vendor, listed, catalog.models) : null;
}

export { CUSTOM_VENDOR_ID };
