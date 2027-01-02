// SSOT for the public /pricing page. The differences the code actually
// enforces between tiers are the project limit and the monthly AI allowance
// (both in src/lib/plan.ts; the allowance is applied by lib/ai-budget/gate.ts).
// Everything a single builder can do is available on every plan — so those
// capabilities live in PRICING_INCLUDED, not as fake per-tier feature gates.
// Prices are the master-plan anchors (docs/master-plan-2026-07.md §7.2), set by
// the founder on 2026-10-17; one edit here, no component changes.
//
// Checkout is a switch (LOKI_PAYMENTS_OPEN, lib/oc-pay.ts). A price is shown
// so a person can decide; while the switch is off the button under it
// reserves the plan (db/schema/plan-reservations.ts) and charges nothing, and
// the copy says exactly that — never WHY the switch is off. A plan is sold
// once its OrangeCat pass exists and the switch is on; the same button then
// becomes "Pay in Bitcoin". Build every surface as the subscription product it
// is about to be: the owner's rule (2026-10-21) is that nothing here may read
// as provisional.

import type { Plan } from "@/db/schema/users";
import { priceInForce } from "@/lib/owner-settings/live";
import { WELCOME_BUILDS, WELCOME_BUILDS_RULE } from "@/config/welcome-changes";
import { PLAN_LIMITS, approxFrontierAnswers, isUnlimitedProjects, planEngineUsd } from "@/lib/plan";

export const PRICING_CURRENCY = "CHF";

export type PricingPlan = {
  key: Plan;
  name: string;
  /**
   * CHF per month. 0 = genuinely free; null = price to be announced — the tier
   * stays visible, no number is shown, and it can be neither reserved nor
   * bought. Mirror any change in orangecat's src/config/loki-passes.ts + re-seed.
   */
  priceMonthly: number | null;
  tagline: string;
  /** The tier's real differentiators — led by the enforced project limit. */
  highlights: string[];
  cta: string;
  /**
   * Draw this tier louder than the others. The SELLER's emphasis — never a
   * claim about what other people bought.
   *
   * It used to render as "Most popular", then "Recommended" on Pro. Loki has
   * 7 users and 0 on any paid plan (checked 2026-09-20), so neither badge was
   * true. While payments are not open the only tier a person can actually
   * start is Free, so that is the one drawn louder, and no badge is rendered.
   */
  featured?: boolean;
};

const projectLimitLabel = (plan: Plan): string =>
  isUnlimitedProjects(plan) ? "Unlimited projects" : `Up to ${PLAN_LIMITS.projects[plan]} projects`;

const aiAllowanceLabel = (plan: Plan): string =>
  `About ${PLAN_LIMITS.aiAnswersMonthly[plan].toLocaleString("en-US")} Loki answers a month, with no daily wait`;

/**
 * Builds on Loki's engine are the bounded part; on your own they are not
 * counted. A plan's builds run on its AI time (lib/build-engine/allowance): a
 * plan that can be given none promises no such build either.
 */
const buildsLabel = (plan: Plan): string =>
  planEngineUsd(plan) > 0
    ? `${PLAN_LIMITS.buildsMonthly[plan]} builds a month on Loki's AI; no limit on your own sign-in or key`
    : "Builds without limit on your own sign-in or key";

/**
 * The engine time a pass includes, said in dollars and in answers — the one
 * figure the labs' pages never give (they say "5x more"). Capped by
 * OpenRouter on the person's own key (lib/plan-engine), so the number is a
 * promise the vendor keeps, not a counter Loki keeps.
 */
const engineLines = (plan: Plan, tail = ""): string[] =>
  planEngineUsd(plan) > 0
    ? [
        `About ${approxFrontierAnswers(planEngineUsd(plan)).toLocaleString("en-US")} Sonnet-class answers a month, for chat and builds${tail}`,
      ]
    : [];

/** Whether any paid plan includes frontier AI time today. */
export const plansIncludeAiTime = (): boolean =>
  PRICING_PLANS.some((p) => planEngineUsd(p.key) > 0);

/** The pages speak of AI time only while a plan includes some. */
export const saidToday = (line: { aiTime?: true }): boolean => !line.aiTime || plansIncludeAiTime();

/** The promise under every price: what happens at the limit, said before anyone pays. */
export const PRICING_PROMISE =
  "Never charged past your plan. When something in it runs out, Loki says so, the free models are one tap away and your own keys keep working. Nothing renews by itself.";

/** CHF a month, until the owner changes one in Business. */
export const BUILT_PRICE = { personal: 15, pro: 40, team: 90 } as const;

/**
 * The plans. A paid plan's price and the lines about its AI time are read when
 * they are asked for, so a change the owner makes in Business (lib/owner-settings)
 * reaches every reader at once; the numbers written here are what stands until
 * then. Never copy one into a constant: it would keep the old figure.
 */
export const PRICING_PLANS: PricingPlan[] = [
  {
    key: "free",
    name: "Free",
    priceMonthly: 0,
    tagline: "Start your first projects and see everything your agents do.",
    highlights: [
      projectLimitLabel("free"),
      "Loki's chat on the free models, from a pool shared by everyone each day",
      `${WELCOME_BUILDS} welcome builds on free models, and as many as you like on your own sign-in or key`,
      "Every feature under “Every plan includes”",
    ],
    cta: "Start free",
    featured: true,
  },
  {
    key: "personal",
    name: "Personal",
    get priceMonthly() {
      return priceInForce("personal", BUILT_PRICE.personal);
    },
    tagline: "For one person who uses Loki every day.",
    get highlights() {
      return [
        ...engineLines("personal"),
        projectLimitLabel("personal"),
        aiAllowanceLabel("personal"),
        buildsLabel("personal"),
        "Everything in Free",
      ];
    },
    cta: "Choose Personal",
  },
  {
    key: "pro",
    name: "Pro",
    get priceMonthly() {
      return priceInForce("pro", BUILT_PRICE.pro);
    },
    tagline: "For people running many projects at once.",
    get highlights() {
      return [
        ...engineLines("pro"),
        projectLimitLabel("pro"),
        aiAllowanceLabel("pro"),
        buildsLabel("pro"),
        "Everything in Personal",
      ];
    },
    cta: "Choose Pro",
  },
  {
    key: "team",
    name: "Team",
    get priceMonthly() {
      return priceInForce("team", BUILT_PRICE.team);
    },
    tagline: "For a studio: shared projects everyone can see.",
    get highlights() {
      return [
        ...engineLines("team", ", shared by the team"),
        projectLimitLabel("team"),
        aiAllowanceLabel("team"),
        buildsLabel("team"),
        "Everything in Pro",
        "Shared projects, roles, and team visibility",
      ];
    },
    cta: "Choose Team",
  },
];

/** True once any paid tier has a price — flips the copy. */
const PRICING_ANNOUNCED = PRICING_PLANS.some((p) => p.priceMonthly !== null && p.priceMonthly > 0);

/** How a plan is paid, under every price. `open`: plans can be paid for now. */
export function pricingBillingNote(open: boolean): string {
  if (!PRICING_ANNOUNCED)
    return "Loki is free while prices are not announced. Nothing is charged until they are, and every feature below is on every plan.";
  const first =
    "Prices are per month, paid in Bitcoin on OrangeCat a month at a time; nothing renews by itself.";
  const last =
    "Your agents run with your own sign-ins and keys, which Loki never bills" +
    (plansIncludeAiTime() ? ", or on Loki's AI within your plan's builds a month." : ".");
  return open
    ? `${first} ${last}`
    : `${first} Reserve a plan today and nothing is charged until checkout opens for your account. You hear from us the day it does. ${last}`;
}

// Available on EVERY plan (all shipped today). Listed once, honestly, instead of
// scattered as per-tier gates the code doesn't apply.
//
// Guarded by scripts/test/plans-copy-truth.ts. Three lines that used to be here
// were false and must not come back: "Local-first execution on … your own
// always-on box" (the always-on box is Loki's shared cloud builder, for
// eligible accounts only), "Cross-model verification" (the cross-model judge
// was removed 2026-09-25, see lib/orchestration/dod-gate.ts) and OpenClaw in
// the agent list (it is a system gateway, not an agent anyone picks).
export const PRICING_INCLUDED: string[] = [
  "One assistant (Loki) over the agents you already use: Claude, Codex, Cursor, Gemini and Grok Build",
  "A feedback button for every site you run: what visitors report becomes work you can hand to an agent, and the visitor hears back when it is fixed",
  "One overview of every project and what its agents are doing",
  "Agents work on your own computer with the free Loki Desktop app, or in a private space of your own on Loki Cloud",
  "Whoever asks for a change pays for it their own way: nobody's request runs on another person's subscription",
  "Give a project a definition of done, and a run is checked against it before it counts as done",
  "Loki keeps your project's code for you, free, and no GitHub account is needed; take it to your own GitHub whenever you want",
  "Memory across projects, autopilot, and the prompt library",
  "Loki's own chat on a key from any AI company you choose: the AI company bills you, Loki never does",
];

/**
 * Row by row, what each plan has — numbers, not adjectives (the pages read on
 * 2026-12-07 that said only "more" told nobody anything). Every value is
 * computed from PLAN_LIMITS, so the table cannot disagree with the code.
 */
const PLAN_ORDER: Plan[] = ["free", "personal", "pro", "team"];
const perPlan = (f: (p: Plan) => string): Record<Plan, string> =>
  Object.fromEntries(PLAN_ORDER.map((p) => [p, f(p)])) as Record<Plan, string>;

export const PRICING_COMPARISON: { label: string; values: Record<Plan, string>; aiTime?: true }[] =
  [
    {
      label: "Frontier AI time a month",
      aiTime: true,
      get values() {
        return perPlan((p) => (planEngineUsd(p) > 0 ? `$${planEngineUsd(p)}` : "—"));
      },
    },
    {
      label: "About that many Sonnet-class answers",
      aiTime: true,
      get values() {
        return perPlan((p) =>
          planEngineUsd(p) > 0
            ? approxFrontierAnswers(planEngineUsd(p)).toLocaleString("en-US")
            : "—",
        );
      },
    },
    {
      label: "Projects",
      values: perPlan((p) => (isUnlimitedProjects(p) ? "Unlimited" : `${PLAN_LIMITS.projects[p]}`)),
    },
    {
      label: "Answers on the free models",
      values: perPlan((p) =>
        PLAN_LIMITS.aiAnswersMonthly[p] > 0
          ? `Daily share + ${PLAN_LIMITS.aiAnswersMonthly[p].toLocaleString("en-US")} a month`
          : "Daily share",
      ),
    },
    {
      label: "Builds on Loki's AI",
      aiTime: true,
      values: perPlan((p) =>
        p === "free"
          ? `None; ${WELCOME_BUILDS} welcome builds on free models`
          : `${PLAN_LIMITS.buildsMonthly[p]} a month`,
      ),
    },
    { label: "Your own keys, no markup", values: perPlan(() => "Yes") },
  ];

/** Questions a person asks before paying — the first one is the one that matters. */
export const PRICING_FAQ: { q: string; a: string; aiTime?: true }[] = [
  {
    q: "Can I ever be charged more than my plan?",
    a: "No. A plan is a pass paid in Bitcoin, a month at a time, and nothing renews by itself. What it includes has an end, and Loki stops there rather than sending a bill.",
  },
  {
    q: "What is AI time?",
    aiTime: true,
    a: "Dollars of frontier model use at the model maker's list price: Claude Sonnet, GPT, Gemini, Grok and others, for Loki's chat and for builds. A short answer on a Sonnet-class model is about one cent.",
  },
  {
    q: "What happens when it runs out?",
    aiTime: true,
    a: "Loki tells you in the answer and offers the free models for it with one tap; your own keys keep working and your projects stay as they are. Buy the next pass early and what was left carries over.",
  },
  {
    q: "What do the welcome builds on Free run on?",
    a: `${WELCOME_BUILDS_RULE} They never run on Loki's paid AI, which is for paid plans, up to what the plan includes. Free models are weaker and sometimes busy; when none can take a build, Loki says so and you build on your own key.`,
  },
  {
    q: "Do I need a plan to use my own key?",
    a: "No. Every plan, Free included, can use your own key from any AI company. The AI company bills you directly and Loki adds nothing.",
  },
  {
    q: "Which models can my plan use?",
    aiTime: true,
    a: "Auto picks per turn: a light model for small things, a Sonnet-class model for most work. You can pin a model in Settings → AI; the most expensive ones use the AI time faster.",
  },
];
