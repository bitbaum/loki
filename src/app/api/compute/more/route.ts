import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { loadPriceList, serversLikeFalkensteinOrBigger } from "@/lib/compute/price-list";
import {
  cloudPriceWords,
  computeSalesAreOpen,
  LOKI_CLOUD_OFFERS,
  marketplaceOpen,
} from "@/lib/compute/marketplace-flags";
import {
  listOffers,
  listOwnCloudRequests,
  listPerks,
  readCloudPrices,
} from "@/db/queries/compute-marketplace";
import { loadMarket } from "@/lib/compute/market-view";
import { computerSharingOpen } from "@/lib/machines/shares";
import { perkAdvice } from "@/lib/compute/perks";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to see more power.", 401);

  const prices = loadPriceList();
  const salesOpen = computeSalesAreOpen();
  const open = marketplaceOpen();
  const [{ perks, emailOptIn }, offers, market, cloudPrices, cloudAsks] = await Promise.all([
    listPerks(userId),
    listOffers(userId),
    loadMarket(userId, open),
    readCloudPrices(),
    salesOpen ? listOwnCloudRequests(userId) : [],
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
    salesOpen,
    marketplaceOpen: open,
    market,
    sharingOpen: computerSharingOpen(),
    lokiCloud: LOKI_CLOUD_OFFERS.map((offer) => ({
      ...offer,
      priceLabel: cloudPriceWords(cloudPrices.get(offer.id), salesOpen),
      asked: cloudAsks
        .filter((ask) => ask.kind === offer.id)
        .slice(0, 1)
        .map((ask) => ({ state: ask.state, answer: ask.answer, priceWords: ask.priceWords })),
    })),
    offers: offers.filter((offer) => offer.kind !== "listing"),
    perks,
    emailOptIn,
    perkAdvice: perkAdvice(perks, null),
  });
}
