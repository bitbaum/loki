/**
 * What using someone's machine costs (redesign PRD 7.11, version 5.12; item
 * R12.9): the five options the PRD asks to be compared, each as a pure rule,
 * so they can be put side by side and chosen from.
 *
 *   free      for people the owner trusts
 *   credit    barter: hours given earn credit, hours used spend it; no money
 *   owner     the owner sets a price per hour
 *   suggested Loki suggests a price from what similar machines charge; the
 *             owner accepts or changes it
 *   dynamic   Loki sets it from supply and demand at that moment, in bounds
 *
 * Paid sharing is off unless the owner's switch LOKI_COMPUTE_SALES_OPEN is on
 * (config/flags; the PRD keeps it off until the owner of Loki decides prices
 * and terms). With it off, the three money options quote nothing and say
 * why; free and credit work. Nothing here moves money or stores anything: a
 * quote is a number and its reason.
 *
 * The price is fixed when it is quoted. A job is never charged a price that
 * changed after the person saw it (the PRD: "shows the user the price before
 * a job starts").
 */
import type { SizeClass } from "@/config/job-needs";

/** The owner's switch for selling machine time (PRD 12.3, 7.11). Off when unset. */
export function computeSalesOpen(env: Record<string, string | undefined> = process.env): boolean {
  return env.LOKI_COMPUTE_SALES_OPEN === "1";
}

export type PricingMode = "free" | "credit" | "owner" | "suggested" | "dynamic";

/**
 * Credit an hour of a machine is worth, by its size. Proposal: an hour of a
 * large machine is worth four of a small one, so a person who shares a small
 * laptop still earns, and cannot drain a large server hour for hour.
 */
export const CREDIT_PER_HOUR: Record<SizeClass, number> = { small: 1, medium: 2, large: 4 };
/** Proposal: a GPU doubles what the hour is worth. */
export const CREDIT_GPU_FACTOR = 2;

/** Dynamic pricing never leaves this band around the base price. Proposal. */
export const DYNAMIC_BOUNDS = { min: 0.5, max: 2 } as const;

export type Offer = {
  mode: PricingMode;
  size: SizeClass;
  gpu: boolean;
  /** The owner's own price per hour, for "owner" and an accepted suggestion. */
  ownerPricePerHour: number | null;
};

export type Market = {
  /** What comparable machines (same size, same GPU or not) charge per hour. */
  similarPricesPerHour: readonly number[];
  /** Jobs waiting for a machine like this, and machines like this that are free. */
  waitingJobs: number;
  freeMachines: number;
};

export type Quote =
  | { kind: "free"; total: 0; perHour: 0; basis: string }
  | { kind: "credit"; total: number; perHour: number; basis: string }
  | { kind: "money"; total: number; perHour: number; basis: string }
  /** No price can be given, and why. The job is not placed there. */
  | { kind: "none"; basis: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The middle price of comparable machines; null when there are none to compare. */
export function suggestedPrice(similar: readonly number[]): number | null {
  const prices = similar.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (prices.length === 0) return null;
  const mid = Math.floor(prices.length / 2);
  return round2(prices.length % 2 ? prices[mid]! : (prices[mid - 1]! + prices[mid]!) / 2);
}

/** Demand over supply, held inside the band. No free machine is the top of the band. */
export function dynamicFactor(market: Pick<Market, "waitingJobs" | "freeMachines">): number {
  if (market.freeMachines <= 0) return market.waitingJobs > 0 ? DYNAMIC_BOUNDS.max : 1;
  const ratio = market.waitingJobs / market.freeMachines;
  return Math.min(DYNAMIC_BOUNDS.max, Math.max(DYNAMIC_BOUNDS.min, round2(ratio)));
}

export function creditPerHour(offer: Pick<Offer, "size" | "gpu">): number {
  return CREDIT_PER_HOUR[offer.size] * (offer.gpu ? CREDIT_GPU_FACTOR : 1);
}

/** The price of `hours` on this machine, fixed now, with its reason in plain words. */
export function quote(
  offer: Offer,
  hours: number,
  market: Market,
  paidSharing: boolean = computeSalesOpen(),
): Quote {
  if (!Number.isFinite(hours) || hours <= 0)
    return { kind: "none", basis: "The job's length is not known, so no price can be shown." };

  if (offer.mode === "free")
    return { kind: "free", total: 0, perHour: 0, basis: "Free: its owner shares it with you." };

  if (offer.mode === "credit") {
    const perHour = creditPerHour(offer);
    return {
      kind: "credit",
      perHour,
      total: round2(perHour * hours),
      basis: `Compute credit, no money: ${perHour} an hour for a ${offer.size} machine${offer.gpu ? " with a GPU" : ""}.`,
    };
  }

  if (!paidSharing)
    return {
      kind: "none",
      basis: "Paid sharing is not open yet, so this machine cannot be used for money.",
    };

  if (offer.mode === "owner") {
    if (offer.ownerPricePerHour === null || offer.ownerPricePerHour <= 0)
      return { kind: "none", basis: "Its owner has not set a price." };
    return {
      kind: "money",
      perHour: offer.ownerPricePerHour,
      total: round2(offer.ownerPricePerHour * hours),
      basis: "The price its owner set.",
    };
  }

  const suggested = suggestedPrice(market.similarPricesPerHour);
  if (offer.mode === "suggested") {
    // The owner's own number wins once they have set one.
    const perHour = offer.ownerPricePerHour ?? suggested;
    if (perHour === null)
      return { kind: "none", basis: "No similar machine has a price to suggest one from." };
    return {
      kind: "money",
      perHour,
      total: round2(perHour * hours),
      basis:
        offer.ownerPricePerHour !== null
          ? "The price its owner set, starting from Loki's suggestion."
          : `Loki's suggestion: the middle price of ${market.similarPricesPerHour.length} similar machines.`,
    };
  }

  // dynamic
  const base = offer.ownerPricePerHour ?? suggested;
  if (base === null)
    return { kind: "none", basis: "No similar machine has a price to start from." };
  const factor = dynamicFactor(market);
  const perHour = round2(base * factor);
  return {
    kind: "money",
    perHour,
    total: round2(perHour * hours),
    basis: `Set by demand now: ${market.waitingJobs} waiting, ${market.freeMachines} free, so ${factor} times the usual ${base}. Fixed for this job.`,
  };
}

/** Credit after a job: the machine's owner earns what the user spends. Nothing is minted or lost. */
export function settleCredit(
  balances: Readonly<Record<string, number>>,
  job: { user: string; owner: string; credit: number },
): { balances: Record<string, number>; ok: boolean; why: string | null } {
  const have = balances[job.user] ?? 0;
  if (job.user === job.owner) return { balances: { ...balances }, ok: true, why: null };
  if (have < job.credit)
    return {
      balances: { ...balances },
      ok: false,
      why: `Not enough credit: ${round2(have)} held, ${job.credit} needed. Sharing a machine earns more.`,
    };
  return {
    balances: {
      ...balances,
      [job.user]: round2(have - job.credit),
      [job.owner]: round2((balances[job.owner] ?? 0) + job.credit),
    },
    ok: true,
    why: null,
  };
}
