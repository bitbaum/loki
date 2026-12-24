import { NextRequest } from "next/server";
import { getPersonSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { z } from "zod";
import {
  chooseOutcome,
  cloudPriceWords,
  computeSalesAreOpen,
  isLokiCloudOfferId,
  LOKI_CLOUD_OFFERS,
} from "@/lib/compute/marketplace-flags";
import { readCloudPrices, saveCloudRequest } from "@/db/queries/compute-marketplace";
import { tellCloudWanted } from "@/lib/compute/market-notify";

const Body = z.object({
  offerId: z.string().min(1).max(40),
  note: z.string().trim().max(400).optional(),
});

/** Ask for room on Loki Cloud. The site owner answers in Business; nothing charges. */
export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in to ask for this.", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;
  const offer = LOKI_CLOUD_OFFERS.find((row) => row.id === body.offerId);
  if (!offer || !isLokiCloudOfferId(body.offerId))
    return jsonError("That option is not on this page.", 400);

  const salesOpen = computeSalesAreOpen();
  const price = salesOpen ? (await readCloudPrices()).get(offer.id) : null;
  const saved = await saveCloudRequest(userId, {
    offer: offer.id,
    note: body.note || null,
    priceWords: price ? cloudPriceWords(price, salesOpen) : null,
  });
  if (!saved.again) await tellCloudWanted(offer.title);

  const outcome = chooseOutcome(salesOpen, saved.again);
  return jsonOk({ charged: outcome.charge, inbox: outcome.inbox, message: outcome.reason });
}
