/**
 * Loki types no price per million tokens for a model.
 *
 * It had a table of its own until 2026-12-31 (`src/config/model-pricing.ts`):
 * six lines matched by a part of the model id, read by the route that records
 * what a run cost. Nothing watched it. The vendors moved, the table did not,
 * and every run on Sonnet 5.x was recorded at $3 and $15 where the page said
 * $2 and $10, every run on Opus 5.5 and 5.6 at $5 and $25 where it said $4 and
 * $20. The shared package's list (`@bitbaum/ai-kit`, `PRICE_LIST`) names the
 * page and the day for every row, and the fleet's daily check
 * (`scripts/ci/ai-offers-age.mjs`) goes red when a page was not read for 45
 * days. So there is one list, and it is not here.
 *
 * This is a tripwire, not a proof. It reads the tracked source for the shapes
 * a price table takes (a model's id beside figures named or placed as prices)
 * and fails on the first one. The patterns are tried against a copy of the old
 * table below, so they cannot stop working unnoticed.
 *
 * Not read, each for its reason:
 *  - tests and previews: rows in the shape of the model catalogue, and
 *    expected results. They are shown or compared, never multiplied by tokens.
 *  - `src/lib/models/store-catalog.ts` types nothing: it reads OpenRouter's
 *    catalogue at run time, for the Models page. That is the shop window. What
 *    a run cost is `src/lib/usage/run-cost.ts`, which asks the package.
 *  - prose (docs, content, the changelog) and comments: a sentence may say
 *    what a model cost on a day.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { costOfUsage } from "@bitbaum/ai-kit";
import { SONNET_CLASS_USD_PER_ANSWER } from "@/lib/plan";

const SOURCE = /\.(?:[cm]?[jt]sx?|json|sh|py|nix)$/;
const NOT_READ: readonly RegExp[] = [
  /^scripts\/test\//,
  /^scripts\/preview\//,
  /(?:^|\/)__tests__\//,
  /\.test\.[cm]?[jt]sx?$/,
  /^drizzle\//, // migrations and their snapshots
  /^evals\//, // recorded outcomes: what runs cost, not what a token costs
  /(?:^|\/)(?:package-lock|pnpm-lock)\.[a-z]+$/,
  /\.generated\.ts$/, // the starter app as strings (its own source is scripts/site-template, which is read)
];

/** Comments say why; they are not what the program computes with. */
const withoutComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1")
    .replace(/^\s*#.*$/gm, "");

// A model's id as a tool or a vendor writes it, or a Claude family's short name.
const MODEL =
  /["'`]((?:[\w.-]+\/)?(?:claude|gpt|grok|gemini|deepseek|llama|mistral|qwen|kimi|glm|o[1-9])[\w.:-]*\d[\w.:-]*|opus|sonnet|haiku|fable)["'`]/gi;
// `inUsd: 5`, `outPerM: 6`, `inputPrice: 2`, `"input_cost_per_token": 0.000003`.
const PRICE_KEY =
  /["']?\b\w*(?:usd|price|rate|cost|dollar|per_?m(?:illion|tok)?|per_?1m)\w*["']?\s*[:=]\s*\d/i;
// `input: 4, output: 20` together: the package's own row.
const IN_KEY = /["']?\b(?:in|input|prompt)["']?\s*:\s*(\d+(?:\.\d+)?)\b/i;
const OUT_KEY = /["']?\b(?:out|output|completion)["']?\s*:\s*(\d+(?:\.\d+)?)\b/i;
// `("claude-opus-5-6", 4, 20)` and `["claude-opus-5-6", 4, 20]`: a row by position.
const BY_POSITION = /^\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*[,)\]]/;

/** A price per million tokens is a small number; a count of tokens is not. */
const likePrice = (n: number) => n > 0 && n < 1000;

/** The text of the `{…}` the position stands in, and of the one that follows it. */
function groupsAt(text: string, from: number, to: number): string[] {
  const groups: string[] = [];
  let depth = 0;
  for (let i = from - 1; i >= Math.max(0, from - 600); i--) {
    if (text[i] === "}") depth++;
    else if (text[i] === "{") {
      if (depth === 0) {
        let d = 0;
        for (let j = i; j < Math.min(text.length, i + 1200); j++) {
          if (text[j] === "{") d++;
          else if (text[j] === "}" && --d === 0) {
            groups.push(text.slice(i, j + 1));
            break;
          }
        }
        break;
      }
      depth--;
    }
  }
  const after = /^\s*["'`]?\s*[:=,]?\s*\{/.exec(text.slice(to, to + 12));
  if (after) {
    const open = to + after[0].length - 1;
    let d = 0;
    for (let j = open; j < Math.min(text.length, open + 600); j++) {
      if (text[j] === "{") d++;
      else if (text[j] === "}" && --d === 0) {
        groups.push(text.slice(open, j + 1));
        break;
      }
    }
  }
  return groups;
}

/** Every place in `text` where a model's id stands beside a price for its tokens. */
function typedPrices(text: string): string[] {
  const code = withoutComments(text);
  const found: string[] = [];
  for (const m of code.matchAll(MODEL)) {
    const at = m.index;
    const end = at + m[0].length;
    const line = code.slice(0, at).split("\n").length;
    const say = (why: string) => found.push(`line ${line}: ${m[1]} ${why}`);
    const tuple = BY_POSITION.exec(code.slice(end, end + 60));
    if (tuple && likePrice(Number(tuple[1])) && likePrice(Number(tuple[2]))) {
      say("is followed by two figures, as a row of prices is");
      continue;
    }
    for (const group of groupsAt(code, at, end)) {
      if (PRICE_KEY.test(group)) {
        say("stands beside a figure named as a price");
        break;
      }
      const [i, o] = [IN_KEY.exec(group), OUT_KEY.exec(group)];
      if (i && o && likePrice(Number(i[1])) && likePrice(Number(o[1]))) {
        say("stands beside an input and an output figure");
        break;
      }
    }
  }
  return found;
}

// ── The patterns find what they are for ──────────────────────────────────────
// The table as it stood until 2026-12-31, and the other shapes one could take.
const OLD_TABLE = `
export const MODEL_RATES: ModelRate[] = [
  { match: "claude-opus-5", inUsd: 5, outUsd: 25 },
  { match: "claude-sonnet-5", inUsd: 3, outUsd: 15 },
];`;
assert.equal(typedPrices(OLD_TABLE).length, 2, "the old table, line by line");
for (const [shape, text] of [
  ["a record by id", `const P = {\n  "claude-opus-5-6": { in: 4, out: 20 },\n};`],
  [
    "the package's row",
    `[{ provider: "anthropic", model: "claude-opus-5-6", input: 4, output: 20 }]`,
  ],
  ["a row by position", `rows.push(price("gpt-6.3-astra", 8, 40));`],
  ["a tuple", `const R = [["x-ai/grok-4.7", 2, 6]];`],
  ["a family's short name", `const R = { model: "sonnet", usdPerMillionIn: 2 };`],
  ["a price per token", `{ "id": "gemini-4-carbon", "input_cost_per_token": 0.000004 }`],
  [
    "over several lines",
    `const R = [\n  {\n    id: "deepseek-v4-pro",\n    name: "DeepSeek",\n    outPerM: 3.96,\n  },\n];`,
  ],
] as const)
  assert.equal(typedPrices(text).length, 1, `${shape} is found`);
// And they leave alone what is not a price.
for (const [shape, text] of [
  ["a model and its limits", `{ model: "claude-opus-5-6", maxTokens: 8192, context: 1000000 }`],
  ["counted tokens", `{ model: "claude-opus-5-6", input: 120000, output: 4000 }`],
  ["a tally that starts at zero", `{ model: "gpt-6.3-astra", input: 0, output: 0 }`],
  ["a comment", `// "claude-sonnet-5" was { inUsd: 3, outUsd: 15 } until 2026-12-31\nconst a = 1;`],
  ["a default model", `const DEFAULT = "claude-opus-5-6";\nconst timeoutMs = 30, retries = 2;`],
  ["a call with a limit", `await ask("gpt-6.3-astra", prompt, 400);`],
] as const)
  assert.deepEqual(typedPrices(text), [], `${shape} is left alone`);

// ── The tracked source has none ──────────────────────────────────────────────
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 << 20 })
  .split("\0")
  .filter((f) => SOURCE.test(f) && !NOT_READ.some((skip) => skip.test(f)) && existsSync(f));
assert.ok(files.length > 3000, `only ${files.length} files were listed: is this the repository?`);
assert.ok(files.includes("src/lib/usage/run-cost.ts"), "the one place that prices a run is read");

const hits = files.flatMap((f) => typedPrices(readFileSync(f, "utf8")).map((h) => `${f}, ${h}`));
assert.deepEqual(
  hits,
  [],
  [
    "A price for a model's tokens is typed in Loki's source.",
    "The shared package has the one list: ask it (costOfUsage, priceOfModel of @bitbaum/ai-kit),",
    "and put a price it lacks into the package, with the page it was read from.",
    ...hits,
  ].join("\n"),
);

// The old table and its names stay gone.
assert.ok(!existsSync("src/config/model-pricing.ts"), "src/config/model-pricing.ts is back");
const named = files.filter(
  (f) =>
    f !== "scripts/test/no-own-price-table.ts" &&
    /\bMODEL_RATES\b|\brateForModel\b|config\/model-pricing\b/.test(
      withoutComments(readFileSync(f, "utf8")),
    ),
);
assert.deepEqual(named, [], "the old table's names are used again");

// ── One figure is derived from a price, by hand: hold it to the list ─────────
// The plans page says about how many Sonnet-class answers a pass buys
// (lib/plan.ts): 2,000 tokens in and 700 out. When the package's price for
// that work moves, this fails, and the figure and the page's words are changed
// on purpose, in a diff somebody reads.
assert.equal(
  costOfUsage("claude-sonnet-5-6", { input: 2000, output: 700 }),
  SONNET_CLASS_USD_PER_ANSWER,
  "lib/plan.ts SONNET_CLASS_USD_PER_ANSWER no longer matches the price list",
);

console.log(`no-own-price-table: ok (${files.length} files read, none types a model's price)`);
