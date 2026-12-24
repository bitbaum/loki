/**
 * Marketplace and Loki Cloud sales stay off until the owner opens them.
 * Loki charges nothing in either: a request is answered by a person. While the
 * marketplace switch is off a listing can be prepared, never published.
 */
import { chf } from "@/lib/compute/market";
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

/** What a Loki Cloud offer costs, or the honest "not set". */
export function cloudPriceWords(
  price: { unit: "hour" | "day" | "month"; rappen: number } | null | undefined,
  salesOpen: boolean,
): string {
  if (!salesOpen) return "Price not set yet";
  if (!price) return "Price on request";
  const per = { hour: "an hour", day: "a day", month: "a month" }[price.unit];
  return `${chf(price.rappen)} ${per}`;
}

/** What Choose answers. A charge is never one of the outcomes. */
export function chooseOutcome(
  salesOpen: boolean,
  again = false,
): { charge: false; inbox: boolean; reason: string } {
  if (!salesOpen) {
    return {
      charge: false,
      inbox: true,
      reason: "Not on sale yet. Loki told the owner that someone wants this. Nothing was charged.",
    };
  }
  return {
    charge: false,
    inbox: !again,
    reason: again
      ? "You already asked for this. The answer comes to your Inbox. Nothing was charged."
      : "Sent. A person answers, and you find the answer here and in your Inbox. Nothing was charged.",
  };
}

/** What a person is told about their listing while the marketplace is closed. */
export const LISTING_WHILE_CLOSED =
  "The marketplace is not open yet. You can prepare a listing now. It stays a draft only you see.";
