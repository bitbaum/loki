import type { Plan } from "@/db/schema";

/**
 * WHICH PLAN, for the badge in the top bar and the account menu.
 *
 * Loki's side of `PlanBadge` (components/plan/PlanBadge.tsx): the component is
 * product-free and takes the same props as Heidi's, so the two can move to
 * accountkit together. This file maps what Loki already stores to those props.
 * PURE: no database, no `process.env`, so the client shell can import it.
 *
 * Where each fact comes from: `users.plan`, `plan_status` and
 * `plan_expires_at` (a pass is a month at a time and never renews by itself,
 * so an end date is always the truth), and whether the person saved a model
 * key of their own (`user_model_keys`, the hidden "plan" vendor excluded).
 */

export type PlanBadgeStatus = "free" | "active" | "expires-soon" | "own-key";

/** The component's props, restated: `lib/` does not import from `components/`. */
export type PlanBadgeProps = {
  planName: string;
  status: PlanBadgeStatus;
  upgradeHref: string | null;
  upgradeLabel: string;
  detail?: string | null;
  caption?: string | null;
  layout?: "row" | "stack";
};

/** What the server read about the signed-in person. */
export type PlanFacts = {
  plan: Plan;
  planStatus: string | null;
  /** The pass's end (ISO), or null when there is none. */
  planExpiresAt: string | null;
  /** A model key of their own is saved (not the plan's capped key). */
  ownKey: boolean;
  /** This Loki's operator: no limits apply, so no badge and nothing to sell. */
  operator: boolean;
};

/** Days before the end at which a pass is "expires soon". */
export const SOON_DAYS = 7;
const DAY_MS = 86_400_000;

const NAME: Record<Plan, string> = {
  free: "Free",
  personal: "Personal",
  pro: "Pro",
  team: "Team",
};

/** The top of the range: nothing above it to sell. */
const TOP: Plan = "team";

export const PLAN_BADGE_WORDS = {
  caption: "Your plan",
  ownKey: "Free, on your own key",
  upgrade: "Upgrade",
  extend: "Extend",
  /** Where Upgrade goes: every plan, side by side. */
  upgradeHref: "/pricing",
  left: (days: number) => (days <= 1 ? "ends today" : `${days} days left`),
  until: (date: string) => `until ${date}`,
  pastDue: "payment is due",
  /** Under the Free badge: the one sentence that says what paying changes. */
  freePitch: "Frontier models and no daily wait from CHF 15 a month.",
  /** The locked row in the chat's model menu, for Free with no own key. */
  lockedTitle: "Frontier models",
  lockedSub: "Claude Sonnet-class answers, in every plan from CHF 15 a month. See the plans.",
  ownKeyPitch: "A plan adds frontier AI time without a key to manage.",
} as const;

/**
 * The badge's props at `now`, or null when no badge is shown (the operator).
 * `formatDate` formats an ISO date in the page's language.
 */
export function planBadgeProps(
  facts: PlanFacts,
  opts: { formatDate: (iso: string) => string; layout?: PlanBadgeProps["layout"]; now?: Date },
): PlanBadgeProps | null {
  if (facts.operator) return null;
  const W = PLAN_BADGE_WORDS;
  const now = (opts.now ?? new Date()).getTime();
  const end = facts.planExpiresAt ? new Date(facts.planExpiresAt).getTime() : NaN;
  // A paid plan with an end in the past is free until the nightly downgrade
  // says so in the row; the badge does not wait for the cron.
  const held = facts.plan !== "free" && (Number.isNaN(end) || end > now);
  const base = { caption: W.caption, layout: opts.layout ?? "row" } as const;

  if (!held) {
    return facts.ownKey
      ? {
          ...base,
          planName: W.ownKey,
          status: "own-key",
          upgradeHref: W.upgradeHref,
          upgradeLabel: W.upgrade,
          detail: W.ownKeyPitch,
        }
      : {
          ...base,
          planName: NAME.free,
          status: "free",
          upgradeHref: W.upgradeHref,
          upgradeLabel: W.upgrade,
          detail: W.freePitch,
        };
  }

  const daysLeft = Number.isNaN(end) ? null : Math.ceil((end - now) / DAY_MS);
  const soon = daysLeft !== null && daysLeft <= SOON_DAYS;
  const detail =
    facts.planStatus === "past_due"
      ? W.pastDue
      : daysLeft === null
        ? null
        : soon
          ? W.left(daysLeft)
          : W.until(opts.formatDate(new Date(end).toISOString()));
  // A pass that is running out is extended on its own plan's page; otherwise
  // the way up is the next plan, and the top plan has none.
  const upgradeHref = soon ? `/pricing/${facts.plan}` : facts.plan === TOP ? null : W.upgradeHref;
  return {
    ...base,
    planName: NAME[facts.plan],
    status: soon || facts.planStatus === "past_due" ? "expires-soon" : "active",
    upgradeHref,
    upgradeLabel: soon ? W.extend : W.upgrade,
    detail,
  };
}
