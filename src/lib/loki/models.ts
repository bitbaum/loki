import type { FreePoolState, ModelHeadroom } from "@/lib/ai/budget-view";

/**
 * The shape of the composer's model menu.
 *
 * Lives here rather than in the route so a CLIENT component can name the type
 * without importing a server route module. A type-only import is erased at
 * build time and would have worked, but it puts a route in the import graph of
 * a bundle that must never reach for one — and the next person to add a
 * non-type import to that line would get no warning at all.
 */

export type LokiModelOption = {
  /** The `model` value to send back with a message. */
  id: string;
  /** The model name on its own, for the row. */
  label: string;
  /** Vendor, for the row's subtitle and grouping. */
  provider: string;
  /** False = listed but not selectable, with `reason` saying why. */
  usable: boolean;
  reason?: string;
  /** True for a model on the user's own key (Settings → AI). */
  own?: boolean;
  /** Own-key rows: the vendor-side model id (the row's `id` is `vendor/model`). */
  model?: string;
  /** Own-key rows: roughly what one answer costs, "about $0.01 an answer". */
  cost?: string;
  /** A locked row: where to get the key or access that unlocks it. */
  unlockHref?: string;
  /** Own-key rows Auto uses for a kind of turn: "Strongest", "Everyday", "Quickest". */
  role?: string;
};

export type LokiModelsResponse = {
  /** The user's own models first, then the server's chain, in order. */
  options: LokiModelOption[];
  /** The model the chain would start at on "Auto", for the Auto row's subtitle. */
  autoStartsAt: string | null;
  /** With own keys: "Auto · balanced — light turns on X, heavy ones on Y". Null on the free chain. */
  autoSummary: string | null;
  /** Where to add a key for a vendor this server has none for. */
  addKeyHref: string;
};

/**
 * A model id as a person reads it: a name and one line on what it is for.
 *
 * The menu used to print raw vendor ids — `openai/gpt-oss-120b`, `:free`
 * suffixes and all — which answer "which one should I pick?" with plumbing.
 * Known families get a written line; anything new still reads cleanly from
 * its id, so a vendor adding a model never shows up as a blank row.
 */
export function describeChatModel(id: string): { name: string; blurb: string } {
  const bare = id
    .split("/")
    .pop()!
    .replace(/:free$/, "");
  const known: [RegExp, string, string][] = [
    [/gpt-oss-120b/, "GPT-OSS 120B", "The strongest open model here — for real work"],
    [/gpt-oss-20b/, "GPT-OSS 20B", "Quick answers, light on budget"],
    [/qwen/i, "", "Good all-rounder, careful with code"],
    [/llama-4|scout|maverick/i, "", "Reads screenshots as well as text"],
    [/llama/i, "", "Fast and dependable for everyday questions"],
    [/deepseek/i, "", "Strong at reasoning and code"],
    [/kimi/i, "", "Long context — whole files at once"],
  ];
  // The router's "any free model" id is not a model called "Free".
  if (bare.toLowerCase() === "free") {
    return { name: "Any free model", blurb: "Whichever free model has room" };
  }
  const pretty = bare
    .split(/[-_]/)
    // Packaging tokens, not names: "Gemma 4 31B It", "Nemotron 3 Super 120B
    // A12b" (owner audit, 2026-11-12).
    .filter((part) => !/^(it|a\d+b|free|instruct)$/i.test(part))
    .map((part) =>
      /^\d+(\.\d+)?b$/i.test(part)
        ? part.toUpperCase()
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ")
    // A version is one number: "Sonnet 5 5" is Sonnet 5.5. Not a size: "4 31B" stays.
    .replace(/\b(\d+) (\d+)\b(?![.\dB])/g, "$1.$2");
  for (const [re, name, blurb] of known) if (re.test(bare)) return { name: name || pretty, blurb };
  return { name: pretty, blurb: "Free to use" };
}

/** Keep own keys independent of shared-pool quotas, and one row per selectable
 * model id: the request wire identifies a model, not a provider/model pair. */
export function partitionModelOptions(
  options: readonly LokiModelOption[],
  headroom: readonly ModelHeadroom[],
  freePoolState?: FreePoolState,
) {
  const quotas = new Map(headroom.map((row) => [row.id, row.state]));
  const unique = new Map<string, LokiModelOption>();
  for (const option of options) {
    const current = unique.get(option.id);
    if (!current || (option.own && !current.own)) unique.set(option.id, option);
  }
  const available: LokiModelOption[] = [];
  const unavailable: LokiModelOption[] = [];
  for (const option of unique.values()) {
    const state = quotas.get(`${option.provider}/${option.id}`);
    (option.usable &&
    (option.own ||
      ((freePoolState === undefined || freePoolState === "ok") && state !== "exhausted"))
      ? available
      : unavailable
    ).push(option);
  }
  return { available, unavailable };
}

/**
 * A model's family and version, from its id: "claude-opus-5-5" is family
 * "claude-opus", version [5, 5]; "grok-4.8-fast" is "grok-fast", [4, 8]. A
 * trailing date (a vendor's snapshot) is neither.
 */
export function modelFamily(model: string): { family: string; version: number[] } {
  const bare = model
    .split("/")
    .pop()!
    .replace(/-\d{8}$/, "");
  const version = (bare.match(/\d+/g) ?? []).map(Number);
  const family = bare
    .replace(/[-.]?\d+(?:[-.]\d+)*/g, "")
    .replace(/--+/g, "-")
    .replace(/^-|-$/g, "");
  return { family: family || bare, version };
}

function newer(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -1;
    const y = b[i] ?? -1;
    if (x !== y) return x > y;
  }
  return false;
}

/**
 * Which of a person's own-key rows are an older version of a family that has
 * a newer one on the same key. The picker shows the newest of each family up
 * front and folds the rest: an Anthropic key listed Opus 4.5, 4.6, 4.7, 4.8,
 * 5 and 5.5 as six equal rows (2026-12-08). The row they picked stays up front.
 */
export function olderVersions(
  rows: ReadonlyArray<Pick<LokiModelOption, "id" | "provider" | "model">>,
  keep?: string,
): Set<string> {
  const best = new Map<string, { id: string; version: number[] }>();
  for (const r of rows) {
    const { family, version } = modelFamily(r.model ?? r.id);
    const key = `${r.provider}/${family}`;
    const cur = best.get(key);
    if (!cur || newer(version, cur.version)) best.set(key, { id: r.id, version });
  }
  const older = new Set<string>();
  for (const r of rows) {
    const { family } = modelFamily(r.model ?? r.id);
    if (r.id !== keep && best.get(`${r.provider}/${family}`)?.id !== r.id) older.add(r.id);
  }
  return older;
}
