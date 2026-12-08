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
    .join(" ");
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
