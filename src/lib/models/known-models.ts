/**
 * What a model id means, from the catalogue of what the labs have out now
 * (lib/models/store-catalog), so a new model is named, marked new and priced
 * without a change to the code. Pure.
 */
import { modelLabel } from "@/lib/claude-transcript";
import type { StoreModel } from "@/lib/models/store-catalog";

type Known = Pick<
  StoreModel,
  "id" | "model" | "name" | "lab" | "released" | "isNew" | "inPerM" | "outPerM"
>;

const FAMILIES = /^(?:opus|sonnet|haiku|fable)$/i;
/** A priced twin or a preview of a model, not a model of its own. */
const VARIANT = /:|-(?:preview|beta|fast|thinking)$/i;

/** "claude-opus-5-6-20261201", "claude-opus-5.6[1m]" and "claude-opus-5.6" are one model. */
const key = (id: string) =>
  id
    .toLowerCase()
    .replace(/\[.*\]$/, "")
    .replace(/^.*\//, "")
    .replace(/-(?:\d{4}-\d{2}-\d{2}|\d{8})$/, "")
    .replace(/[\s._]+/g, "-");

const newest = (models: readonly Known[]) =>
  [...models].sort((a, b) => (b.released ?? 0) - (a.released ?? 0))[0] ?? null;

/** The newest model of a Claude family: what the alias "opus" stands for. */
export function newestOfFamily<M extends Known>(family: string, models: readonly M[]): M | null {
  const own = models.filter(
    (m) =>
      m.lab === "anthropic" &&
      !VARIANT.test(m.model) &&
      m.model.toLowerCase().split("-").includes(family.toLowerCase()),
  );
  return newest(own) as M | null;
}

/** The catalogue's row for exactly this id; null when it lists none. */
export function catalogModel<M extends Known>(id: string, models: readonly M[]): M | null {
  const want = key(id);
  return models.find((m) => !m.model.includes(":") && key(m.model) === want) ?? null;
}

/** "Opus 5.6 (latest)" for the alias "opus", "Opus 5.5" for a full id. */
export function modelTitle(id: string, models: readonly Known[]): string {
  if (FAMILIES.test(id)) {
    const m = newestOfFamily(id, models);
    const name = m
      ? modelLabel(m.model.replace(/\./g, "-"))
      : `${id[0]!.toUpperCase()}${id.slice(1).toLowerCase()}`;
    return `${name} (latest)`;
  }
  const label = modelLabel(id);
  return label === id ? (catalogModel(id, models)?.name ?? id) : label;
}

const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Zurich",
  });

/** One line under a model in a list; null when there is nothing new to say. */
export function modelNews(id: string, models: readonly Known[]): string | null {
  const alias = FAMILIES.test(id);
  const m = alias ? newestOfFamily(id, models) : catalogModel(id, models);
  if (!m?.isNew || m.released === null) return null;
  // Which version an alias starts is the installed tool's knowledge, not ours.
  return alias
    ? `New: ${m.name}, out since ${day(m.released)}. Used here once the tool on this machine knows it.`
    : `New since ${day(m.released)}`;
}

const SHOWN = 4;

/** "New: GPT-6.3-Astra (22 Dec)" for a tool's list on Compute. */
export function newModelsLine(
  ids: readonly string[] | undefined,
  models: readonly Known[],
): string | null {
  const found = new Map<string, Known>();
  for (const id of ids ?? []) {
    const m = FAMILIES.test(id) ? newestOfFamily(id, models) : catalogModel(id, models);
    if (m?.isNew && m.released !== null) found.set(m.id, m);
  }
  if (found.size === 0) return null;
  const list = [...found.values()].sort((a, b) => b.released! - a.released!);
  const more = list.length - SHOWN;
  return `New: ${list
    .slice(0, SHOWN)
    .map((m) => `${m.name} (${day(m.released!)})`)
    .join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/** List price per million tokens, as published now; null when none is. */
export function catalogRate(
  id: string,
  models: readonly Known[],
): { inUsd: number; outUsd: number } | null {
  const m = catalogModel(id, models);
  return m && m.inPerM !== null && m.outPerM !== null
    ? { inUsd: m.inPerM, outUsd: m.outPerM }
    : null;
}

/**
 * The name of a model on somebody's key, wherever it is shown: the
 * catalogue's own, however the vendor spells the id; else the family and
 * version of a Claude id; else the id, which is then all anyone knows.
 */
export function keyModelName(
  vendor: string,
  id: string,
  models: readonly (Pick<StoreModel, "id" | "model" | "name"> & { vendor?: string | null })[],
): string {
  const hit =
    models.find((m) => m.id === id || (m.vendor === vendor && m.model === id)) ??
    models.find((m) => !m.model.includes(":") && key(m.model) === key(id));
  if (hit) return hit.name;
  const label = modelLabel(id.replace(/\./g, "-"));
  return /^claude-/i.test(id) ? label : id;
}
