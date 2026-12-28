/**
 * What a person has at each AI company (R132): the plan in the tool's own
 * word, what is left of it, what Loki used of a key, and the sentence Loki
 * answers with. Companies, prices and balances are tested where they live, in
 * `@bitbaum/ai-kit` (test/market.test.js). The Codex sign-in below has the
 * shape Codex 0.171 writes; names and addresses are made up.
 *
 * Run: npx tsx scripts/test/ai-accounts.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCodexPlan, sanitizeInventory } from "@/lib/agents/provider-inventory";
import { planRetrieval, SOURCE_LIMITS } from "@/lib/agent/plan";
import { accountSentence, lokiAccounts, type ReportedTool } from "@/lib/compute/ai-accounts";

// ── the plan, read on the machine ──
const home = fs.mkdtempSync(path.join(os.tmpdir(), "loki-plan-"));
fs.mkdirSync(path.join(home, ".codex"));
const claims = {
  email: "a@example.com",
  "https://api.openai.com/auth": { chatgpt_plan_type: "plus" },
};
const token = `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const old = process.env.CODEX_HOME;
delete process.env.CODEX_HOME;
assert.equal(readCodexPlan(home), null, "not signed in");
fs.writeFileSync(
  path.join(home, ".codex/auth.json"),
  JSON.stringify({ tokens: { id_token: token } }),
);
assert.equal(readCodexPlan(home), "plus");
if (old) process.env.CODEX_HOME = old;
fs.rmSync(home, { recursive: true });

const entry = { id: "claude", label: "Claude Code", kind: "cli", auth: "login", installed: true };
assert.equal(sanitizeInventory([{ ...entry, plan: "max_20x" }])?.[0]?.plan, "max_20x");
assert.equal(sanitizeInventory([{ ...entry, plan: "<b>x</b>" }])?.[0]?.plan, undefined);

// ── what is shown ──
const tool = (over: Partial<ReportedTool>): ReportedTool => ({
  id: "claude",
  label: "Claude Code",
  auth: "login",
  machine: "Anna's laptop",
  ...over,
});
const accounts = lokiAccounts({
  tools: [
    tool({ machine: "Loki Cloud" }),
    tool({ plan: "max_20x" }),
    tool({ id: "codex", label: "Codex", plan: "pro" }),
    tool({ id: "grok", label: "Grok", auth: "none" }),
    tool({ id: "cursor", label: "Cursor", plan: "team_of_ten" }),
    tool({ id: "aider", label: "Aider" }),
  ],
  keys: ["deepseek", "openrouter"],
  balances: {
    deepseek: { state: "told", left: [{ amount: 110.5, currency: "USD" }] },
    openrouter: { state: "no-answer" },
  },
  usage: [{ vendor: "deepseek", calls30d: 12, tokens30d: 34_000 }],
  now: Date.parse("2026-12-28T11:00:00Z"),
});
const says = (id: string) => accountSentence(accounts.find((a) => a.company.id === id)!);
assert.deepEqual(accounts.map((a) => a.company.id).sort(), [
  "anthropic",
  "cursor",
  "deepseek",
  "openai",
  "openrouter",
]);
assert.equal(
  accounts.find((a) => a.company.id === "anthropic")!.saidBy,
  "Claude Code on Anna's laptop",
  "of two machines, the one that names the plan",
);
assert.match(says("anthropic"), /Claude Ultra.*\$200 a month.*\$200 of API money/);
assert.match(says("anthropic"), /balance not known \(https:\/\//);
assert.match(says("anthropic"), /Whether it was claimed is only on https:\/\//);
assert.match(says("openai"), /one of ChatGPT Pro 100, .*At least \$100/, "no plan is guessed");
assert.match(says("cursor"), /team_of_ten/, "an unknown plan is said as the tool says it");
assert.match(says("deepseek"), /12 times.*110\.50 USD left/);
assert.match(says("openrouter"), /balance not known/);

// An older agent says the plan only beside the limits.
const older = lokiAccounts({
  tools: [
    tool({
      id: "codex",
      label: "Codex",
      limits: { windows: [], plan: "plus", readAt: "2026-12-28T11:34:00Z", source: "test" },
    }),
  ],
  keys: [],
  balances: {},
  usage: [],
  now: Date.parse("2026-12-28T12:00:00Z"),
});
assert.match(accountSentence(older[0]!), /ChatGPT Plus, CHF 20 a month/);

// ── asked in words ──
for (const q of [
  "Which AI subscriptions do I have?",
  "What is my API balance?",
  "How much is left of my Claude plan?",
  "what did the OpenRouter credits go to",
])
  assert.ok(planRetrieval(q).sources.includes("ai_accounts"), q);
assert.ok(!planRetrieval("Who are my clients?").sources.includes("ai_accounts"));
assert.equal(SOURCE_LIMITS.ai_accounts.lead, 1);

console.log("ai-accounts: ok");
