/**
 * The Business area's first screen, as facts (redesign PRD 9.2 point 1):
 * four key figures, each with where it comes from, and up to five "Now"
 * cards, each a fact, why it matters, one next step and a status.
 *
 * Pure. The figures are the same numbers Loki exports to the owner's unified
 * admin (lib/admin-metrics/export), so this screen and that admin cannot
 * disagree. A figure Loki does not record is "Not recorded" or "Not live
 * yet", never zero, and is left out of any total.
 */
import type { AdminMetricsExport } from "@/lib/admin-metrics/export";

export type BusinessFigure = {
  label: string;
  /** As shown: a number, "CHF 87", or the words for "no reading". */
  value: string;
  /** Whether `value` is a reading (false: the words for none). */
  known: boolean;
  /** Where it comes from, shown with it. */
  source: string;
};

const count = (n: number | null): { value: string; known: boolean } =>
  n === null ? { value: "Not recorded", known: false } : { value: String(n), known: true };

export function businessFigures(metrics: AdminMetricsExport): BusinessFigure[] {
  const customers = metrics.revenue.customers_by_plan;
  const paying = customers === null ? null : Object.values(customers).reduce((n, c) => n + c, 0);
  return [
    {
      label: "Active in 30 days",
      ...count(metrics.users.active_30d),
      source: "Accounts that sent a prompt to a project or a message to Loki in the last 30 days.",
    },
    {
      label: "Sign-ups in 30 days",
      ...count(metrics.users.signups),
      source: "Accounts created in the last 30 days.",
    },
    {
      label: "Paying accounts",
      ...count(paying),
      source:
        "Accounts with a settled pass in force. A plan granted by hand is not counted: it brings in nothing.",
    },
    {
      label: "Monthly revenue",
      ...(metrics.revenue.mrr_gross === null
        ? { value: "Not live yet", known: false }
        : { value: `CHF ${metrics.revenue.mrr_gross}`, known: true }),
      source:
        "The monthly price of the paying accounts' plans, summed. Fees and refunds are not subtracted: Loki does not record them.",
    },
  ];
}

export type FinanceState =
  | { state: "not-set" }
  | { state: "unusable" }
  | { state: "ready"; checks: ReadonlyArray<{ ok: boolean }> };

function financeCard(finance: FinanceState): NowCard | null {
  const card = (title: string, why: string, label: string): NowCard => ({
    id: "financial-model",
    title,
    why,
    next: { label, href: "/admin/money#model" },
    status: "Decide",
  });
  if (finance.state === "not-set")
    return card(
      "The financial model has no inputs",
      "Until its inputs are on this server, no cost, break-even or check can be shown.",
      "See what it needs",
    );
  if (finance.state === "unusable")
    return card(
      "The financial model's inputs could not be used",
      "No cost, break-even or check is shown until they are corrected.",
      "See what is wrong",
    );
  const failing = finance.checks.filter((c) => !c.ok).length;
  if (failing === 0) return null;
  return card(
    failing === 1
      ? "A check of the financial model fails"
      : `${failing} checks of the financial model fail`,
    "A plan may cost more to serve than its price allows.",
    "See the checks",
  );
}

export type NowStatus = "Decide" | "Watch" | "On track";

export type NowCard = {
  id: string;
  /** The fact. */
  title: string;
  /** Why it matters, one sentence. */
  why: string;
  /** The one next step, or null when there is none to take here. */
  next: { label: string; href: string } | null;
  status: NowStatus;
};

/**
 * The "Now" cards, most pressing first, at most five. Each is made only from
 * a fact that was read; a fact that could not be read makes no card.
 */
export function nowCards(input: {
  metrics: AdminMetricsExport;
  signupsOpen: boolean;
  /** People on the waitlist; null when it could not be read. */
  waitlist: { waiting: number; confirmed: number } | null;
  /** The financial model as it stands on this server. */
  finance: FinanceState;
}): NowCard[] {
  const cards: NowCard[] = [];
  const { metrics } = input;
  const customers = metrics.revenue.customers_by_plan;
  const paying = customers === null ? null : Object.values(customers).reduce((n, c) => n + c, 0);

  if (!input.signupsOpen) {
    const w = input.waitlist;
    cards.push({
      id: "signups-paused",
      title: "Sign-ups are paused",
      why:
        w === null
          ? "Nobody new can make an account. The waitlist could not be read just now."
          : w.confirmed > 0
            ? `Nobody new can make an account. ${w.confirmed} ${w.confirmed === 1 ? "person has" : "people have"} confirmed a place on the waitlist${w.waiting > w.confirmed ? `, ${w.waiting - w.confirmed} more have not confirmed yet` : ""}.`
            : "Nobody new can make an account, and nobody has confirmed a place on the waitlist yet.",
      next: { label: "See sign-ups", href: "/admin/people#sign-ups" },
      status: "Decide",
    });
  }
  if (paying === 0) {
    cards.push({
      id: "no-paying",
      title: "No account pays yet",
      why: "Revenue is nothing until a pass is settled. Plans granted by hand are not revenue.",
      next: { label: "See plans and revenue", href: "/admin/money#plans" },
      status: "Watch",
    });
  } else if (paying !== null && paying > 0) {
    cards.push({
      id: "paying",
      title: `${paying} ${paying === 1 ? "account pays" : "accounts pay"}`,
      why:
        metrics.revenue.mrr_gross === null
          ? "Their plans' prices are not in francs, so no monthly figure is shown."
          : `Their plans come to CHF ${metrics.revenue.mrr_gross} a month before fees.`,
      next: { label: "See plans and revenue", href: "/admin/money#plans" },
      status: "On track",
    });
  }
  if (metrics.users.signups !== null && metrics.users.active_30d !== null) {
    const active = metrics.users.active_30d;
    cards.push({
      id: "activity",
      title: `${active} ${active === 1 ? "account was" : "accounts were"} active in the last 30 days`,
      why: `${metrics.users.active_7d ?? "An unknown number"} of them in the last 7 days, ${metrics.users.active_1d ?? "an unknown number"} in the last day.`,
      next: null,
      status: active > 0 ? "On track" : "Watch",
    });
  }
  const finance = financeCard(input.finance);
  if (finance) cards.push(finance);
  return cards.slice(0, 5);
}
