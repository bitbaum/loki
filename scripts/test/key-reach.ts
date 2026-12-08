/**
 * Auto offers only what a key can call, in the vendor's own spelling.
 *
 * Pins (owner's first Anthropic key, 2026-12-07): a lab key's candidates are
 * the catalogue's models that the key's own `/models` listed — a dated
 * snapshot counts for its alias, an unlisted model (Mythos) is not offered,
 * and with no list (vendor could not be asked) the catalogue stands as
 * before. The add-key form preselects Auto's standard pick, not the
 * strongest.
 *
 * Run: npx tsx scripts/test/key-reach.ts
 */
import assert from "node:assert/strict";
import { candidatesFor, listedHas, lockedFor, suggestFrom } from "@/lib/models/candidates";
import type { StoreModel } from "@/lib/models/store-catalog";

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const m = (
  model: string,
  index: number,
  inPerM: number,
  outPerM: number,
  tier: StoreModel["tier"],
): StoreModel =>
  ({
    id: `anthropic/${model}`,
    model,
    name: model,
    lab: "anthropic",
    vendor: "anthropic",
    index,
    inPerM,
    outPerM,
    tier,
    tools: true,
    free: false,
  }) as unknown as StoreModel;

// The catalogue, written OpenRouter's way.
const CATALOG = [
  m("claude-fable-5.2", 65, 8, 40, "frontier"),
  m("claude-opus-5.5", 61, 4, 20, "frontier"),
  m("claude-sonnet-5.5", 55, 2, 10, "standard"),
  m("claude-haiku-5.5", 37, 0.1, 0.5, "economy"),
  m("claude-opus-4.5", 50, 5, 25, "frontier"),
  m("claude-mythos-5.2", 70, 20, 100, "frontier"),
];
// What the key itself listed, Anthropic's way.
const LISTED = [
  "claude-fable-5-2",
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-opus-4-5-20251101",
];
const key = { vendor: "anthropic" as const, model: "claude-sonnet-5-5" };

console.log("key-reach:");

check("a dated snapshot counts for its alias; a prefix that is not a date does not", () => {
  const listed = new Set(LISTED);
  assert.equal(listedHas(listed, "claude-opus-4-5"), true);
  assert.equal(listedHas(listed, "claude-sonnet-5-5"), true);
  assert.equal(
    listedHas(listed, "claude-opus-5"),
    false,
    "claude-opus-5-5 is not a snapshot of it",
  );
  assert.equal(listedHas(listed, "claude-mythos-5-2"), false);
});

check("Auto offers the key's own models, dashed, and nothing it never listed", () => {
  const reach = new Map([["anthropic", new Set(LISTED)]]);
  const ids = candidatesFor([key], CATALOG, reach).map((c) => c.model);
  assert.deepEqual(ids.sort(), [
    "claude-fable-5-2",
    "claude-haiku-5-5",
    "claude-opus-4-5",
    "claude-opus-5-5",
    "claude-sonnet-5-5",
  ]);
  const sonnet = candidatesFor([key], CATALOG, reach).find((c) => c.model === "claude-sonnet-5-5");
  assert.equal(sonnet?.outPerM, 10, "the stored model matches its catalogue row: name and price");
});

check("a model the key lists before the catalogue knows it is offered at once, chat only", () => {
  // 2026-12-08: "what if Grok 4.8 comes out? Will it automatically find it?"
  const xai = { vendor: "xai" as const, model: "grok-4.7" };
  const reach = new Map([
    ["xai", new Set(["grok-4.7", "grok-4.8-fast", "grok-4.8-fast-20261201", "grok-imagine-image"])],
  ]);
  const got = candidatesFor([xai], CATALOG, reach);
  const ids = got.map((c) => c.model);
  assert.ok(ids.includes("grok-4.8-fast"), "the new model is offered");
  assert.ok(!ids.includes("grok-4.8-fast-20261201"), "its dated snapshot is not a second row");
  assert.ok(!ids.includes("grok-imagine-image"), "an image model is not a chat choice");
  const fresh = got.find((c) => c.model === "grok-4.8-fast");
  assert.equal(fresh?.name, "Grok 4.8 Fast");
  assert.equal(fresh?.inPerM, null, "no price is invented for it");
});

check("locked: what the held key does not list, and the strongest of a lab with no key", () => {
  const labs = [
    { id: "anthropic" as const, label: "Anthropic" },
    { id: "xai" as const, label: "xAI" },
  ];
  const grok = {
    ...CATALOG[0],
    id: "x-ai/grok-4.8",
    model: "grok-4.8",
    name: "Grok 4.8",
    lab: "x-ai",
    vendor: "xai",
    index: 66,
  } as unknown as StoreModel;
  const reach = new Map([["anthropic", new Set(LISTED)]]);
  const locked = lockedFor([key], [...CATALOG, grok], reach, labs);
  const mythos = locked.find((l) => l.vendor === "anthropic");
  assert.equal(mythos?.model, "claude-mythos-5-2", "the strongest model the key does not list");
  assert.match(mythos?.reason ?? "", /Not on your Anthropic key/);
  assert.equal(locked.filter((l) => l.vendor === "anthropic").length, 1, "only what is missing");
  const xai = locked.find((l) => l.vendor === "xai");
  assert.equal(xai?.model, "grok-4.8");
  assert.match(xai?.reason ?? "", /Needs a xAI key/);
  // A router key reaches every lab: nothing "needs a key" then.
  const withRouter = lockedFor(
    [key, { vendor: "openrouter" as const }],
    [...CATALOG, grok],
    reach,
    labs,
  );
  assert.equal(withRouter.filter((l) => l.vendor === "xai").length, 0);
  // No list from the vendor: offer, never lock.
  assert.equal(lockedFor([key], CATALOG, new Map(), labs).length, 0);
});

check("with no list from the vendor, the catalogue stands (dashed), as before", () => {
  const ids = candidatesFor([key], CATALOG).map((c) => c.model);
  assert.ok(ids.includes("claude-mythos-5-2"));
  assert.equal(new Set(ids).size, ids.length, "no model twice");
});

check("a pasted key preselects Auto's everyday pick, not the strongest", () => {
  const s = suggestFrom("anthropic", LISTED, CATALOG);
  assert.equal(s?.model, "claude-sonnet-5-5");
  assert.match(s!.why, /most questions/);
  assert.equal(
    suggestFrom("anthropic", ["claude-unknown-9"], CATALOG)?.model,
    "claude-unknown-9",
    "one model listed: that one",
  );
});

console.log(`\nkey-reach: ${passed} passed`);
