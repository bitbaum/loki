/**
 * Loki's presentations (redesign PRD 9.2 point 5): the registry.
 *
 * Two rules keep a deck true:
 *   1. Its words are the site's own. Every sentence below is read from the
 *      copy the public pages already show (config/marketing-content,
 *      config/plans, config/brand), so a deck cannot say what the site does
 *      not, and a sentence changed there changes here.
 *   2. Its numbers are never typed. A slide names a figure by key and the
 *      figure comes from its source when the deck is shown
 *      (lib/admin/deck-figures). A test fails on a digit in a slide's words.
 *
 * Both decks are the owner's to finish. They are shown to the owner only
 * (Business › Presentations) until a personal link can open them.
 */
import { APP_NAME } from "@/config/brand";
import {
  HOME_SAFETY_NOTE,
  HOME_STEPS,
  INVESTORS,
  MISSION,
  WHERE_IT_RUNS,
} from "@/config/marketing-content";
import { DOCS_GUIDES } from "@/config/docs-guides";
import { PRICING_PLANS, PRICING_PROMISE } from "@/config/plans";
import type { DeckDefinition } from "@/lib/business/deck";

const steps = HOME_STEPS.map((s) => `${s.title}. ${s.body}`);
const team = PRICING_PLANS.find((p) => p.key === "team")!;
const widget = DOCS_GUIDES.find((g) => g.id === "widget")!;

export const PRESENTATIONS: readonly DeckDefinition[] = [
  {
    slug: "investors",
    title: `${APP_NAME}: overview for investors`,
    audience: "investors",
    status: "draft",
    slides: [
      {
        cover: true,
        kicker: `${APP_NAME} · for investors`,
        title: MISSION.statement,
        body: [INVESTORS.thesis],
      },
      { kicker: "Why now", title: INVESTORS.headline, bullets: INVESTORS.whyNow },
      {
        kicker: "What a person does",
        title: "Say it, see it built, say what to change",
        bullets: steps,
      },
      {
        kicker: "Where the work runs",
        title: WHERE_IT_RUNS.title,
        body: [WHERE_IT_RUNS.lede],
        bullets: WHERE_IT_RUNS.options.map((o) => `${o.label}: ${o.body}`),
      },
      {
        kicker: "Today",
        title: "What is built",
        body: [INVESTORS.built],
      },
      {
        kicker: "How it earns",
        title: "A pass, paid up front",
        body: [PRICING_PROMISE],
        figures: ["price.personal", "price.pro", "price.team"],
      },
      {
        kicker: "Where it stands today",
        title: "The numbers as they are",
        bullets: INVESTORS.traction,
        figures: ["accounts.active", "accounts.signups", "accounts.paying", "revenue.monthly"],
      },
      {
        kicker: "The model",
        title: "What it costs to run",
        body: [
          "These come from the financial model. A cost that is not known is left out of the total and named there.",
        ],
        figures: [
          "costs.monthly",
          "sale.costs.most",
          "breakeven.personal",
          "breakeven.pro",
          "breakeven.team",
        ],
      },
      { kicker: "The ask", title: "What the raise is for", body: [INVESTORS.ask] },
    ],
  },
  {
    slug: "studios",
    title: `${APP_NAME} for studios`,
    audience: "customers",
    status: "draft",
    slides: [
      {
        cover: true,
        kicker: `${APP_NAME} · for studios`,
        title: team.tagline,
        body: [MISSION.paragraphs[0]!],
      },
      { kicker: "How it works", title: "Say it, see it built, say what to change", bullets: steps },
      { kicker: "Your clients' sites", title: widget.title, body: [widget.body, HOME_SAFETY_NOTE] },
      {
        kicker: "Where the work runs",
        title: WHERE_IT_RUNS.title,
        bullets: WHERE_IT_RUNS.options.map((o) => `${o.label}: ${o.body}`),
      },
      {
        kicker: "What it costs you",
        title: "One pass for the studio",
        body: [PRICING_PROMISE],
        figures: ["price.team", "ai.team"],
      },
    ],
  },
];

export function presentation(slug: string): DeckDefinition | null {
  return PRESENTATIONS.find((d) => d.slug === slug) ?? null;
}
