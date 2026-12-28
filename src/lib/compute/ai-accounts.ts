/**
 * What a person has at each AI company (R132): the plan, what is left of it,
 * the API credits that come with it, the API balance, and what it went to.
 *
 * The owner, 28 Dec 2026: "Loki is supposed to have all the information about
 * my compute … my subscriptions, my API balance … what the balance went to,
 * and … if that information is not pullable from these providers, maybe the
 * link to where I could see that information."
 *
 * Nothing is made up. The plan is the word the tool on the person's machine
 * says (provider-inventory `plan`); a balance is the company's own answer to
 * the person's own key; what a company tells no program is said in one
 * sentence, with the page that has it. Pure: no I/O.
 */
import { limitLines, type ToolLimits } from "@/lib/agents/tool-limits";

export type AccountLink = { label: string; url: string };

type Plan = {
  name: string;
  /** What the company charges for it, as its own price page said on READ_ON. */
  price?: string;
  /** API credits that come with it each month. */
  credits?: string;
};

type Company = {
  id: string;
  label: string;
  /** The tool on a machine that is signed in with this company's plan. */
  tool?: string;
  /** This company's id among the keys a person gave Loki. */
  vendor?: string;
  plans: Record<string, Plan>;
  /** Where the credits that come with a plan are claimed. */
  claim?: { how: string; link: AccountLink };
  /** Why no balance is shown when the company tells it to no program. */
  noBalance: string;
  links: AccountLink[];
};

/** The day every price, credit and link below was read at the company itself. */
export const READ_ON = "28 Dec 2026";

const CLAUDE_CLAIM = "Claimed once, by linking a Console organisation. That choice is final.";

export const COMPANIES: readonly Company[] = [
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    tool: "claude",
    vendor: "anthropic",
    plans: {
      pro: { name: "Claude Pro" },
      max: { name: "Claude Max", price: "$100 a month", credits: "$100" },
      max_5x: { name: "Claude Max 5x", price: "$100 a month", credits: "$100" },
      // Claude Code still says "max_20x"; the $200 plan on the price page is Ultra.
      max_20x: {
        name: "Claude Max 20x (now sold as Ultra)",
        price: "$200 a month",
        credits: "$200",
      },
      ultra: { name: "Claude Ultra", price: "$200 a month", credits: "$200" },
    },
    claim: {
      how: CLAUDE_CLAIM,
      link: { label: "Claim the credits", url: "https://claude.ai/settings/billing" },
    },
    noBalance: "Anthropic tells a balance to no program. The page below has it.",
    links: [
      { label: "Plan and billing", url: "https://claude.ai/settings/billing" },
      { label: "What is left of the plan", url: "https://claude.ai/settings/usage" },
      { label: "API balance", url: "https://platform.claude.com/spending/billing" },
      { label: "What the API money went to", url: "https://platform.claude.com/spending/cost" },
    ],
  },
  {
    id: "openai",
    label: "OpenAI (ChatGPT)",
    tool: "codex",
    vendor: "openai",
    plans: {
      free: { name: "ChatGPT Free" },
      go: { name: "ChatGPT Go" },
      plus: { name: "ChatGPT Plus", price: "CHF 20 a month" },
      // Codex says "pro" for all three; which one, only the billing page knows.
      pro: {
        name: "ChatGPT Pro",
        price: "$100, $200 or $500 a month",
        credits: "as much as the plan costs",
      },
      business: { name: "ChatGPT Business", credits: "$20 or $100 a seat, at most $500" },
    },
    claim: {
      how: "Claimed once, by linking an API organisation of yours.",
      link: { label: "Claim the credits", url: "https://chatgpt.com/settings/billing" },
    },
    noBalance: "OpenAI tells a balance to no ordinary key. The page below has it.",
    links: [
      { label: "Plan and billing", url: "https://chatgpt.com/settings/billing" },
      { label: "What is left of the plan", url: "https://chatgpt.com/settings/usage" },
      {
        label: "API balance",
        url: "https://platform.openai.com/settings/organization/billing/overview",
      },
      { label: "What the API money went to", url: "https://platform.openai.com/usage" },
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    vendor: "openrouter",
    plans: {},
    noBalance: "Give Loki your OpenRouter key and the balance stands here.",
    links: [
      { label: "Balance", url: "https://openrouter.ai/settings/credits" },
      { label: "What the money went to", url: "https://openrouter.ai/activity" },
    ],
  },
  {
    id: "google",
    label: "Google (Gemini)",
    tool: "gemini",
    vendor: "google",
    plans: {},
    noBalance: "Google tells a balance to no program. The page below has it.",
    links: [
      { label: "API use", url: "https://aistudio.google.com/usage" },
      { label: "What you were charged", url: "https://console.cloud.google.com/billing/reports" },
    ],
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    tool: "grok",
    vendor: "xai",
    plans: {},
    noBalance: "The balance is on xAI's own page.",
    links: [{ label: "API balance and use", url: "https://console.x.ai" }],
  },
  {
    id: "cursor",
    label: "Cursor",
    tool: "cursor",
    plans: {},
    noBalance: "Cursor tells its use to no program. The page below has it.",
    links: [{ label: "Plan and use", url: "https://cursor.com/dashboard" }],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    vendor: "deepseek",
    plans: {},
    noBalance: "Give Loki your DeepSeek key and the balance stands here.",
    links: [{ label: "Balance and use", url: "https://platform.deepseek.com/usage" }],
  },
  {
    id: "groq",
    label: "Groq",
    vendor: "groq",
    plans: {},
    noBalance: "Groq tells a balance to no program. The page below has it.",
    links: [{ label: "Balance and use", url: "https://console.groq.com/settings/billing" }],
  },
  {
    id: "mistral",
    label: "Mistral",
    vendor: "mistral",
    plans: {},
    noBalance: "Mistral tells a balance to no program. The page below has it.",
    links: [{ label: "Balance and use", url: "https://console.mistral.ai/billing" }],
  },
];

/** A tool as one machine reported it. */
export type ReportedTool = {
  id: string;
  label: string;
  auth: "key" | "login" | "none";
  plan?: string;
  limits?: ToolLimits | null;
  /** The machine it stands on, and when that machine last spoke. */
  machine: string;
};

export type OwnUse = { vendor: string; calls30d: number; tokens30d: number };

export type AiAccount = {
  id: string;
  label: string;
  /** "Claude Max 20x (now sold as Ultra), $200 a month". Null: none is known. */
  plan: string | null;
  /** Where the plan was read, or why there is none. */
  planFrom: string;
  /** What is left of the plan, a line each. */
  left: string[];
  /** The API credits that come with the plan, and how they are claimed. */
  credits: { line: string; claim: AccountLink } | null;
  /** The company's own words on the balance, or the one sentence why not. */
  balance: string[];
  balanceKnown: boolean;
  /** What Loki itself asked of the person's key. */
  usedByLoki: string | null;
  links: AccountLink[];
};

const n = (v: number) => v.toLocaleString("en-US");

/** The newest report of a signed-in tool: two machines are often on one plan. */
function toolOf(tools: readonly ReportedTool[], id: string | undefined): ReportedTool | null {
  const mine = tools.filter((t) => t.id === id && t.auth === "login");
  const at = (t: ReportedTool) => Date.parse(t.limits?.readAt ?? "") || 0;
  return (
    mine.sort((a, b) => Number(Boolean(b.plan)) - Number(Boolean(a.plan)) || at(b) - at(a))[0] ??
    null
  );
}

export function aiAccounts(input: {
  tools: readonly ReportedTool[];
  /** Companies the person gave Loki a key for. */
  vendors: readonly string[];
  /** The company's own answer per vendor; null when it was asked and did not answer. */
  balances: Readonly<Record<string, string[] | null>>;
  usage: readonly OwnUse[];
  now: number;
  timeZone?: string;
}): AiAccount[] {
  const { tools, vendors, balances, usage, now, timeZone } = input;
  return COMPANIES.flatMap((c): AiAccount[] => {
    const tool = toolOf(tools, c.tool);
    const hasKey = c.vendor !== undefined && vendors.includes(c.vendor);
    if (!tool && !hasKey) return [];
    const plan = tool?.plan ? c.plans[tool.plan.toLowerCase()] : undefined;
    const used = usage.find((u) => u.vendor === c.vendor && u.calls30d > 0);
    const told = c.vendor && c.vendor in balances ? balances[c.vendor] : undefined;
    return [
      {
        id: c.id,
        label: c.label,
        plan: tool?.plan ? [plan?.name ?? tool.plan, plan?.price].filter(Boolean).join(", ") : null,
        planFrom: !tool
          ? "No tool of yours is signed in with a plan here."
          : tool.plan
            ? `As ${tool.label} on ${tool.machine} says.${plan?.price ? ` The price is the company's own, read ${READ_ON}.` : ""}`
            : `${tool.label} on ${tool.machine} is signed in and does not say on which plan.`,
        left: tool?.limits
          ? limitLines({ id: tool.id, label: tool.label, limits: tool.limits }, now, timeZone)
          : [],
        credits:
          plan?.credits && c.claim
            ? {
                line: `API credits come with it each month: ${plan.credits}. ${c.claim.how} Unused ones end with the billing month.`,
                claim: c.claim.link,
              }
            : null,
        balance: told ?? [told === null ? `${c.label} did not answer just now.` : c.noBalance],
        balanceKnown: Boolean(told),
        usedByLoki: used
          ? `Loki used your key ${n(used.calls30d)} times in the last 30 days, ${n(used.tokens30d)} tokens.`
          : null,
        links: c.links,
      },
    ];
  });
}

/** Companies that are not in the list yet, so that the page can say how to add them. */
export function missingAccounts(accounts: readonly AiAccount[]): string[] {
  return COMPANIES.filter((c) => !accounts.some((a) => a.id === c.id)).map((c) => c.label);
}

/** One account in one sentence, for Loki's answers and other AI tools. */
export function accountSentence(a: AiAccount): string {
  return [
    `${a.label}: ${a.plan ?? "plan not known"}`,
    a.left.filter((l) => !l.startsWith("Read ") && !l.startsWith("Plan:")).join("; "),
    a.credits?.line,
    a.balanceKnown ? a.balance.join(" ") : `balance not known (${a.links.at(-1)!.url})`,
    a.usedByLoki,
  ]
    .filter(Boolean)
    .join(". ");
}
