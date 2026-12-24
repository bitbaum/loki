/**
 * A new model is named, marked new and priced from the live catalogue, without
 * a change to the code (redesign PRD, intake of 22 Dec 2026, 22:36).
 */
import assert from "node:assert/strict";
import { priceUsage } from "@/config/model-pricing";
import {
  catalogModel,
  catalogRate,
  modelNews,
  modelTitle,
  newModelsLine,
  keyModelName,
  newestOfFamily,
} from "@/lib/models/known-models";
import { shapeStoreCatalog, type OpenRouterModel } from "@/lib/models/store-catalog";

const now = Date.parse("2026-12-23T09:00:00Z");
const row = (id: string, name: string, out: string, usd: [number, number]): OpenRouterModel => ({
  id,
  name,
  created: Date.parse(out) / 1000,
  pricing: { prompt: String(usd[0] / 1e6), completion: String(usd[1] / 1e6) },
});
const { models } = shapeStoreCatalog(
  [
    row("anthropic/claude-opus-5.5", "Anthropic: Claude Opus 5.5", "2026-10-01", [5, 25]),
    row("anthropic/claude-opus-5.6", "Anthropic: Claude Opus 5.6", "2026-12-20", [4, 20]),
    row("anthropic/claude-opus-5.6:thinking", "Claude Opus 5.6 (thinking)", "2026-12-21", [9, 9]),
    row("anthropic/claude-opus-5.6-fast", "Claude Opus 5.6 Fast", "2026-12-22", [30, 150]),
    row("anthropic/claude-sonnet-5.6", "Anthropic: Claude Sonnet 5.6", "2026-12-20", [3, 15]),
    row("openai/gpt-6.3-astra", "OpenAI: GPT-6.3-Astra", "2026-12-22", [2, 12]),
    row("openai/gpt-6.2-sol", "OpenAI: GPT-6.2-Sol", "2026-10-10", [1, 6]),
  ],
  now,
);

assert.equal(newestOfFamily("opus", models)?.id, "anthropic/claude-opus-5.6");
assert.equal(newestOfFamily("fable", models), null);
for (const id of ["claude-opus-5-6", "claude-opus-5-6-20261201", "claude-opus-5.6[1m]"])
  assert.equal(catalogModel(id, models)?.id, "anthropic/claude-opus-5.6", id);
assert.equal(catalogModel("claude-opus-5", models), null, "a family's start is not a model");

assert.equal(modelTitle("opus", models), "Opus 5.6 (latest)");
assert.equal(modelTitle("claude-opus-5-5", models), "Opus 5.5");
assert.equal(modelTitle("fable", models), "Fable (latest)", "not in the catalogue");
assert.equal(modelTitle("gpt-6.3-astra", models), "GPT-6.3-Astra");
assert.equal(modelTitle("my-local-model", models), "my-local-model");

assert.equal(modelNews("gpt-6.3-astra", models), "New since 22 Dec");
assert.equal(modelNews("gpt-6.2-sol", models), null, "ten weeks old");
assert.match(
  modelNews("opus", models)!,
  /^New: Claude Opus 5\.6, out since 20 Dec\. Used here once/,
);
assert.equal(
  newModelsLine(["sonnet", "gpt-6.3-astra", "gpt-6.2-sol"], models),
  "New: GPT-6.3-Astra (22 Dec), Claude Sonnet 5.6 (20 Dec)",
);
assert.equal(newModelsLine(["gpt-6.2-sol"], models), null);
assert.equal(newModelsLine(undefined, []), null);

// The published price counts; the table in the code stands in for the rest.
const used = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 };
const published = (id: string) => catalogRate(id, models);
assert.equal(priceUsage({ "claude-opus-5-6-20261201": used }, published).costUsd, 4);
assert.equal(priceUsage({ "claude-opus-4-1": used }, published).costUsd, 15);
assert.equal(priceUsage({ "gpt-6.3-astra": used }, published).costUsd, 2);
assert.deepEqual(priceUsage({ "future-x": used }, published).unpricedModels, ["future-x"]);
// A model on somebody's key is named, never shown as its id where a name is known.
assert.equal(keyModelName("anthropic", "claude-sonnet-5-5", []), "Sonnet 5.5");
assert.equal(keyModelName("anthropic", "claude-sonnet-5.5", []), "Sonnet 5.5");
assert.equal(
  keyModelName("anthropic", "claude-opus-5-6-20261201", models),
  catalogModel("claude-opus-5-6", models)!.name,
);
assert.equal(keyModelName("custom", "my-local.model", models), "my-local.model");
console.log("known-models: ok");
