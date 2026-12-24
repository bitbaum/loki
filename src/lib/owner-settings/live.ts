/**
 * What the owner changed from Business, as this process knows it (R16, R16.2):
 * the sign-ups switch and the plans' prices and AI time. Read here without a
 * database call, because the sign-up gate and every price are read in many
 * places that cannot wait. ./load.ts fills it at start-up, again after every
 * change, and once a minute.
 *
 * Pure and safe to import anywhere. In a browser it is always empty: a client
 * component is given its prices by the page.
 */
import type { Plan } from "@/db/schema/users";

export type PlanChange = { priceMonthly: number | null; engineUsd: number | null };

export type OwnerSettings = {
  /** The owner's choice; null: none made; "unreadable": nobody can say, so it is closed. */
  signups: boolean | null | "unreadable";
  plans: Partial<Record<Plan, PlanChange>>;
  /**
   * Plans are on sale and this server cannot make the keys their AI time runs
   * on: no plan includes any until it can, on every page and in every pass, so
   * nobody pays for something they would not get.
   */
  noAiTime?: boolean;
};

// On globalThis: the start-up hook and the pages are separate bundles of one process.
const holder = globalThis as typeof globalThis & { __lokiOwnerSettings?: OwnerSettings };

export function ownerSettings(): OwnerSettings | null {
  return holder.__lokiOwnerSettings ?? null;
}

export function holdOwnerSettings(next: OwnerSettings | null): void {
  if (next) holder.__lokiOwnerSettings = next;
  else delete holder.__lokiOwnerSettings;
}

/** The price in force for a plan, given the one in config/plans.ts. */
export function priceInForce(plan: Plan, built: number): number {
  return ownerSettings()?.plans[plan]?.priceMonthly ?? built;
}

/** The AI time in force for a plan, given the one in lib/plan.ts. */
export function engineUsdInForce(plan: Plan, built: number): number {
  if (ownerSettings()?.noAiTime) return 0;
  return ownerSettings()?.plans[plan]?.engineUsd ?? built;
}
