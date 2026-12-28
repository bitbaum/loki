/**
 * What a person has at each AI company (R132), with what only Loki knows added:
 * what is left of a plan as their tools report it, and what Loki asked of a key.
 *
 * The companies, plans, prices, API money, balances and alternatives are
 * `@bitbaum/ai-kit/market`'s: a wrong price is corrected there, for every
 * product at once. Pure: no I/O.
 */
import {
  AI_OFFERS,
  aiAccounts,
  planWord,
  priceWords,
  type AiAccount,
  type Balance,
  type CompanyId,
} from "@bitbaum/ai-kit/market";
import { limitLines, type ToolLimits } from "@/lib/agents/tool-limits";

/** The tool on a machine that signs in with a company's plan. */
const COMPANY_OF_TOOL: Record<string, CompanyId> = {
  claude: "anthropic",
  codex: "openai",
  gemini: "google",
  grok: "xai",
  cursor: "cursor",
};

/** The day the oldest price among the offers was read at its source. */
export const READ_ON = AI_OFFERS.map((o) => o.read).sort()[0]!;

/** A tool as one machine reported it. */
export type ReportedTool = {
  id: string;
  label: string;
  auth: "key" | "login" | "none";
  plan?: string;
  limits?: ToolLimits | null;
  /** The machine it stands on. */
  machine: string;
};

export type OwnUse = { vendor: string; calls30d: number; tokens30d: number };

export type LokiAccount = AiAccount & {
  /** What is left of the plan, and what Loki used of the key, a line each. */
  more: string[];
};

const n = (v: number) => v.toLocaleString("en-US");

export function lokiAccounts(input: {
  tools: readonly ReportedTool[];
  /** Companies the person gave Loki a key for. */
  keys: readonly string[];
  balances: Readonly<Record<string, Balance>>;
  usage: readonly OwnUse[];
  now: number;
  timeZone?: string;
}): LokiAccount[] {
  const { keys, balances, usage, now, timeZone } = input;
  const at = (t: ReportedTool) => Date.parse(t.limits?.readAt ?? "") || 0;
  // Two machines are often on one plan: one that names it first, then the newest.
  // An agent from before 0.8.107 names it only beside the limits.
  const tools = input.tools
    .filter((t) => t.auth === "login" && COMPANY_OF_TOOL[t.id])
    .map((t) => ({ ...t, plan: t.plan ?? planWord(t.limits?.plan) ?? undefined }))
    .sort((a, b) => Number(Boolean(b.plan)) - Number(Boolean(a.plan)) || at(b) - at(a));
  const plans = tools.map((t) => ({
    company: COMPANY_OF_TOOL[t.id]!,
    word: t.plan ?? null,
    saidBy: `${t.label} on ${t.machine}`,
  }));
  return aiAccounts({ plans, keys, balances }).map((a) => {
    const tool = tools.find((t) => COMPANY_OF_TOOL[t.id] === a.company.id);
    const used = usage.find((u) => u.vendor === a.company.id && u.calls30d > 0);
    return {
      ...a,
      more: [
        ...(tool?.limits
          ? limitLines({ id: tool.id, label: tool.label, limits: tool.limits }, now, timeZone)
          : []),
        ...(used
          ? [
              `Loki used your key ${n(used.calls30d)} times in the last 30 days, ${n(used.tokens30d)} tokens.`,
            ]
          : []),
      ],
    };
  });
}

function balanceSentence(a: AiAccount): string {
  const b = a.balance;
  if (b.state === "told") {
    const said = [
      ...b.left.map((x) => `${x.amount.toFixed(2)} ${x.currency} left on the API`),
      ...(b.spentThisMonth === undefined
        ? []
        : [`${b.spentThisMonth.toFixed(2)} USD spent this month`]),
      ...(b.freeLeftToday === undefined ? [] : [`${n(b.freeLeftToday)} free requests left today`]),
    ];
    if (said.length) return said.join(", ");
  }
  const page = a.company.pages.balance ?? a.company.pages.plan;
  return `API balance not known${page ? ` (${page})` : ""}`;
}

/** One account in one sentence, for Loki's answers and other AI tools. */
export function accountSentence(a: LokiAccount): string {
  const price = a.plan && priceWords(a.plan);
  const plan = a.plan
    ? `${a.plan.name}${price ? `, ${price}` : ""}`
    : a.couldBe.length
      ? `one of ${a.couldBe.map((o) => o.name).join(", ")}`
      : (a.planWord ?? (a.saidBy ? "signed in, plan not known" : "no plan known"));
  return [
    `${a.company.label}: ${plan}`,
    a.more.filter((l) => !l.startsWith("Read ") && !l.startsWith("Plan:")).join("; "),
    a.credits
      ? `${a.credits.atLeast ? "At least " : ""}$${a.credits.usd} of API money comes with it each month. ${a.credits.how} Whether it was claimed is only on ${a.credits.url}`
      : "",
    balanceSentence(a),
    a.company.pages.costs ? `What it went to: ${a.company.pages.costs}` : "",
  ]
    .filter(Boolean)
    .join(". ");
}
