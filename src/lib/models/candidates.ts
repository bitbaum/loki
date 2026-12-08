import { vendorById, wireModelId, type OwnKeyConfig, type VendorId } from "@/config/model-vendors";
import { autoPicks, type Candidate } from "@/lib/models/auto-picks";
import { NOT_CHAT, type StoreModel } from "@/lib/models/store-catalog";

/** "grok-4.8-fast" → "Grok 4.8 Fast": a name for a model no catalogue has named yet. */
function displayName(id: string): string {
  return id
    .replace(/-\d{8}$/, "")
    .split("-")
    .map((p) => (/^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ")
    .replace(/(\d) (\d)/g, "$1.$2");
}

/**
 * What a person's keys can reach, as Auto's candidates. Pure — no database —
 * so the rules are testable on their own (scripts/test/key-reach.ts);
 * routing.ts feeds them from the database and the catalogue cache.
 */

/**
 * Whether a vendor's list names this id — itself, or a dated snapshot of it.
 * Anthropic lists `claude-opus-4-5-20251101` and answers to `claude-opus-4-5`
 * as its alias; requiring the exact string would drop every such model.
 */
export function listedHas(listed: ReadonlySet<string>, id: string): boolean {
  if (listed.has(id)) return true;
  for (const x of listed) {
    if (x.startsWith(`${id}-`) && /^\d{8}$/.test(x.slice(id.length + 1))) return true;
  }
  return false;
}

/**
 * What one key can reach, as the catalogue knows it. `reach` is what each lab
 * key's own `/models` listed (lib/models/key-reach.ts): when a vendor is in
 * it, only those of the catalogue's models are offered.
 */
export function candidatesFor(
  keys: ReadonlyArray<Pick<OwnKeyConfig, "vendor" | "model">>,
  models: readonly StoreModel[],
  reach: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const add = (c: Candidate) => {
    const k = `${c.vendor}/${c.model}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(c);
    }
  };
  const fromModel = (vendor: VendorId, model: string, m: StoreModel): Candidate => ({
    vendor,
    model,
    name: m.name,
    index: m.index,
    inPerM: m.inPerM,
    outPerM: m.outPerM,
    tier: m.tier,
    tools: m.tools ? true : null,
  });
  for (const key of keys) {
    const vendor = vendorById(key.vendor);
    if (!vendor) continue;
    // The stored model is always a candidate, with the catalogue's numbers
    // when it matches a row and unknowns when it does not.
    const stored = vendor.routed
      ? models.find((m) => m.id === key.model)
      : models.find(
          (m) =>
            m.vendor === key.vendor &&
            wireModelId(key.vendor, m.model) === wireModelId(key.vendor, key.model),
        );
    add(
      stored
        ? fromModel(key.vendor, wireModelId(key.vendor, key.model), stored)
        : {
            vendor: key.vendor,
            model: wireModelId(key.vendor, key.model),
            name: key.model,
            index: null,
            inPerM: null,
            outPerM: null,
            tier: "standard",
            tools: null,
          },
    );
    // A router reaches everything the catalogue lists (not the free router
    // rows, which the catalogue prices at zero and Auto must not lean on
    // from a paid key); a lab key reaches its own namespace. A host or an
    // endpoint reaches only what was stored — their catalogues are theirs.
    if (vendor.routed) {
      for (const m of models)
        if (!m.free && !m.id.endsWith(":free")) add(fromModel(key.vendor, m.id, m));
    } else if (vendor.kind === "lab") {
      // In the vendor's own spelling: the id Auto shows is the id it sends.
      // Only what the key itself listed, when the vendor said.
      for (const m of models) {
        if (m.vendor !== key.vendor || m.id.includes(":")) continue;
        const id = wireModelId(key.vendor, m.model);
        const listed = reach.get(key.vendor);
        if (!listed || listedHas(listed, id)) add(fromModel(key.vendor, id, m));
      }
      // What the key lists that the catalogue does not know yet: a model
      // released this morning (a Grok 4.8) is usable the moment the vendor
      // lists it, before OpenRouter prices it. Chat models only, and a dated
      // snapshot of a model already offered is that model, not a second row.
      const listed = reach.get(key.vendor);
      if (listed) {
        for (const raw of listed) {
          const id = wireModelId(key.vendor, raw);
          if (NOT_CHAT.test(id) || seen.has(`${key.vendor}/${id}`)) continue;
          const base = id.replace(/-\d{8}$/, "");
          if (base !== id && seen.has(`${key.vendor}/${base}`)) continue;
          add({
            vendor: key.vendor,
            model: id,
            name: displayName(id),
            index: null,
            inPerM: null,
            outPerM: null,
            tier: "standard",
            tools: null,
          });
        }
      }
    }
  }
  return out;
}

/**
 * The model to preselect for a pasted key: Auto's standard pick among what the
 * key listed. The form preselected the STRONGEST, so an Anthropic key arrived
 * on Opus and read as "this key is Opus" (2026-12-07).
 */
export function suggestFrom(
  vendor: VendorId,
  listed: readonly string[],
  models: readonly StoreModel[],
): { model: string; why: string } | null {
  const wire = new Set(listed.map((m) => wireModelId(vendor, m)));
  const candidates = candidatesFor(
    [{ vendor, model: listed[0]! }],
    models,
    new Map([[vendor, wire]]),
  );
  const standard = autoPicks(candidates).find((p) => p.tier === "standard");
  const match = standard && listed.find((m) => wireModelId(vendor, m) === standard.model);
  if (!match) return null;
  return {
    model: match,
    why: "Chosen for you: the best value for most questions. Auto still uses the cheaper and the stronger models on this key when a turn calls for them.",
  };
}

/** A model the picker shows but cannot use yet, and what would unlock it. */
export type LockedModel = {
  vendor: VendorId;
  model: string;
  name: string;
  /** What unlocks it, in a person's words. */
  reason: string;
};

/**
 * What a person's keys do NOT reach, worth showing next to what they do
 * (2026-12-08: "which models are not available to us but can be unlocked,
 * and how to unlock them"). Two kinds, both from the catalogue:
 * - a lab whose key is held, for its strongest models that key does not list
 *   (access is the vendor's to grant, so the reason says where to ask);
 * - a lab with no key, for its single strongest model.
 * A router key reaches every lab, so with one held nothing "needs a key".
 * Pure, like candidatesFor; at most `perVendor` rows a lab.
 */
export function lockedFor(
  keys: ReadonlyArray<Pick<OwnKeyConfig, "vendor">>,
  models: readonly StoreModel[],
  reach: ReadonlyMap<string, ReadonlySet<string>>,
  labs: readonly { id: VendorId; label: string }[],
  perVendor = 3,
): LockedModel[] {
  const held = new Set<string>(keys.map((k) => k.vendor));
  const router = keys.some((k) => vendorById(k.vendor)?.routed);
  const strongest = (vendor: VendorId) =>
    models
      .filter(
        (m) =>
          m.vendor === vendor &&
          !m.free &&
          !m.id.includes(":") &&
          m.index !== null &&
          !NOT_CHAT.test(m.model),
      )
      .sort((a, b) => (b.index ?? 0) - (a.index ?? 0));
  const out: LockedModel[] = [];
  for (const lab of labs) {
    if (held.has(lab.id)) {
      const listed = reach.get(lab.id);
      if (!listed) continue; // the vendor did not say: offer, do not lock
      const missing = strongest(lab.id)
        .map((m) => ({ m, id: wireModelId(lab.id, m.model) }))
        .filter(({ id }) => !listedHas(listed, id))
        .slice(0, perVendor);
      for (const { m, id } of missing)
        out.push({
          vendor: lab.id,
          model: id,
          name: m.name,
          reason: `Not on your ${lab.label} key. ${lab.label} decides which models an account can use: check its console.`,
        });
    } else if (!router) {
      const top = strongest(lab.id)[0];
      if (top)
        out.push({
          vendor: lab.id,
          model: wireModelId(lab.id, top.model),
          name: top.name,
          reason: `Needs a ${lab.label} key. Add one in Models, or one OpenRouter key for every lab.`,
        });
    }
  }
  return out;
}
