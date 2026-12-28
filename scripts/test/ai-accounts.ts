/**
 * What a person has at each AI company (R132): the plan in the tool's own
 * word, the credits that come with it, the balance or where it stands. The
 * two sign-in answers below have the shape Claude Code 2.1.357 and Codex
 * 0.171 write; names and addresses are made up.
 *
 * Run: npx tsx scripts/test/ai-accounts.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { planFromStatus, readCodexPlan, sanitizeInventory } from "@/lib/agents/provider-inventory";
import { planRetrieval } from "@/lib/agent/plan";
import { balanceOf, deepSeekBalanceLines } from "@/lib/ai/vendor-balance";
import {
  accountSentence,
  aiAccounts,
  COMPANIES,
  missingAccounts,
  type ReportedTool,
} from "@/lib/compute/ai-accounts";

async function main() {
  // ── the plan, read on the machine ──
  const said = JSON.stringify({
    loggedIn: true,
    authMethod: "claude.ai",
    email: "anna@example.com",
    orgName: "Anna",
    subscriptionType: "max",
    planTier: "max_20x",
  });
  assert.equal(planFromStatus(said), "max_20x", "the level says more than the plan's name");
  assert.equal(planFromStatus('{"loggedIn":true,"subscriptionType":"pro"}'), "pro");
  assert.equal(planFromStatus("Logged in using ChatGPT"), null);
  assert.equal(planFromStatus('{"planTier":"anna@example.com wrote this"}'), null, "one word only");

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

  // ── the balance, asked of the company ──
  const seen: string[] = [];
  const answer =
    (body: unknown, ok = true) =>
    async (url: string) => {
      seen.push(url);
      return new Response(JSON.stringify(body), { status: ok ? 200 : 401 });
    };
  const balance = {
    is_available: true,
    balance_infos: [{ currency: "USD", total_balance: "110.5" }],
  };
  assert.deepEqual(deepSeekBalanceLines(balance), ["Left: 110.50 USD."]);
  assert.deepEqual(await balanceOf("deepseek", "k", answer(balance)), ["Left: 110.50 USD."]);
  assert.equal(await balanceOf("deepseek", "k", answer({}, false)), null, "asked, no answer");
  assert.equal(await balanceOf("anthropic", "k", answer(balance)), undefined, "tells no program");
  assert.deepEqual(seen, Array(2).fill("https://api.deepseek.com/user/balance"));

  // ── what is shown ──
  const now = Date.parse("2026-12-28T11:00:00Z");
  const tool = (over: Partial<ReportedTool>): ReportedTool => ({
    id: "claude",
    label: "Claude Code",
    auth: "login",
    machine: "Anna's laptop",
    ...over,
  });
  const accounts = aiAccounts({
    tools: [
      tool({ machine: "Loki Cloud" }),
      tool({ plan: "max_20x" }),
      tool({ id: "codex", label: "Codex", plan: "plus" }),
      tool({ id: "grok", label: "Grok", auth: "none" }),
      tool({ id: "cursor", label: "Cursor", plan: "team_of_ten" }),
    ],
    vendors: ["deepseek", "openrouter"],
    balances: { deepseek: ["Left: 110.50 USD."], openrouter: null },
    usage: [{ vendor: "deepseek", calls30d: 12, tokens30d: 34_000 }],
    now,
  });
  const by = Object.fromEntries(accounts.map((a) => [a.id, a]));
  assert.deepEqual(Object.keys(by).sort(), [
    "anthropic",
    "cursor",
    "deepseek",
    "openai",
    "openrouter",
  ]);
  assert.match(by.anthropic!.plan!, /Max 20x.*\$200 a month/);
  assert.match(by.anthropic!.planFrom, /Anna's laptop/, "the machine that said it");
  assert.match(by.anthropic!.credits!.line, /\$200/);
  assert.equal(by.openai!.credits, null, "Plus brings no API credits");
  assert.equal(by.cursor!.plan, "team_of_ten", "an unknown plan is shown as the tool says it");
  assert.deepEqual(
    [by.deepseek!.balanceKnown, by.deepseek!.balance],
    [true, ["Left: 110.50 USD."]],
  );
  assert.match(by.deepseek!.usedByLoki!, /12 times/);
  assert.match(by.openrouter!.balance[0]!, /did not answer/);
  assert.match(by.anthropic!.balance[0]!, /no program/);
  assert.ok(missingAccounts(accounts).includes("Groq"));
  assert.match(accountSentence(by.anthropic!), /balance not known \(https:\/\//);

  // ── asked in words ──
  for (const q of [
    "Which AI subscriptions do I have?",
    "What is my API balance?",
    "How much is left of my Claude plan?",
    "what did the OpenRouter credits go to",
  ])
    assert.ok(planRetrieval(q).sources.includes("ai_accounts"), q);
  assert.ok(!planRetrieval("Who are my clients?").sources.includes("ai_accounts"));

  for (const c of COMPANIES) {
    assert.ok(c.links.length, `${c.label} has a page to look at`);
    for (const l of c.links) assert.equal(new URL(l.url).protocol, "https:");
  }
  console.log("ai-accounts: ok");
}

void main();
