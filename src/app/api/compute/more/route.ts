import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { loadPriceList, serversLikeFalkensteinOrBigger } from "@/lib/compute/price-list";
import {
  computeSalesAreOpen,
  listingBlockedCopy,
  LOKI_CLOUD_OFFERS,
  marketplaceOpen,
} from "@/lib/compute/marketplace-flags";
import { listOffers, listPerks } from "@/db/queries/compute-marketplace";
import { computerSharingOpen } from "@/lib/machines/shares";
import { perkAdvice } from "@/lib/compute/perks";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to see more power.", 401);

  const prices = loadPriceList();
  const [{ perks, emailOptIn }, offers] = await Promise.all([
    listPerks(userId),
    listOffers(userId),
  ]);

  return jsonOk({
    prices: {
      readAt: prices.read_at,
      stale: prices.stale,
      staleLabel: prices.staleLabel,
      sources: prices.sources,
      servers: serversLikeFalkensteinOrBigger(prices),
      gpuServers: prices.hetzner_gex,
      gpusByHour: prices.lambda_1x,
    },
    salesOpen: computeSalesAreOpen(),
    marketplaceOpen: marketplaceOpen(),
    sharingOpen: computerSharingOpen(),
    listingBlocked: listingBlockedCopy(),
    lokiCloud: LOKI_CLOUD_OFFERS.map((offer) => ({
      ...offer,
      price: null as number | null,
      priceLabel: "Price not set yet",
    })),
    offers,
    perks,
    emailOptIn,
    perkAdvice: perkAdvice(perks, null),
  });
}
