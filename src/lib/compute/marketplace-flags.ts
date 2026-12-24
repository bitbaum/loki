/**
 * Marketplace and Loki Cloud sales stay off until the owner opens them.
 * Choose never charges. A listing never goes live while the marketplace
 * switch is off.
 */
import { computeSalesOpen } from "@/lib/compute/pricing";

export function marketplaceOpen(env: Record<string, string | undefined> = process.env): boolean {
  return env.LOKI_MARKETPLACE_OPEN === "1";
}

export function computeSalesAreOpen(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return computeSalesOpen(env);
}

export const LOKI_CLOUD_OFFERS = [
  {
    id: "session-room",
    title: "Session room on Loki Cloud",
    detail: "Your AI tools keep working while your computer is off · counted by the hour",
  },
  {
    id: "gpu-hours",
    title: "GPU hours through Loki",
    detail: "Loki rents the GPU and you get one bill · open models, images, video, fine-tuning",
  },
  {
    id: "always-on",
    title: "An always-on server, run by Loki",
    detail: "A Hetzner server Loki sets up and looks after for you",
  },
] as const;

export type LokiCloudOfferId = (typeof LOKI_CLOUD_OFFERS)[number]["id"];

export function isLokiCloudOfferId(value: string): value is LokiCloudOfferId {
  return LOKI_CLOUD_OFFERS.some((offer) => offer.id === value);
}

/** What Choose does. A charge is never one of the outcomes. */
export function chooseOutcome(
  salesOpen: boolean,
  price: number | null,
): { charge: false; inbox: boolean; reason: string } {
  if (!salesOpen) {
    return {
      charge: false,
      inbox: true,
      reason: "Not on sale yet. Loki told the owner that someone wants this. Nothing was charged.",
    };
  }
  if (price === null) {
    return {
      charge: false,
      inbox: true,
      reason:
        "Price not set yet. Loki told the owner that someone wants this. Nothing was charged.",
    };
  }
  return {
    charge: false,
    inbox: true,
    reason: "Loki asked the owner to confirm. Nothing was charged.",
  };
}

export function listingStateAfterSave(
  marketplaceIsOpen: boolean,
  requested: "draft" | "live" | "paused",
): "draft" | "live" | "paused" {
  if (!marketplaceIsOpen) return "draft";
  return requested;
}

export const LISTING_MISSING = ["payments", "identity checks", "terms"] as const;

export function listingBlockedCopy(): string {
  const [last, ...rest] = [...LISTING_MISSING].reverse();
  return `A listing stays a draft until ${rest.reverse().join(", ")} and ${last} exist. Nothing goes live.`;
}
