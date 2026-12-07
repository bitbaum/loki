import { vendorById, wireModelId, type OwnKeyConfig, type VendorId } from "@/config/model-vendors";
import { autoPicks, type Candidate } from "@/lib/models/auto-picks";
import type { StoreModel } from "@/lib/models/store-catalog";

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
