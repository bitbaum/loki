import { NextRequest } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { z } from "zod";
import {
  chooseOutcome,
  computeSalesAreOpen,
  isLokiCloudOfferId,
  LOKI_CLOUD_OFFERS,
} from "@/lib/compute/marketplace-flags";
import { saveRequest } from "@/db/queries/compute-marketplace";
import { insertAlert } from "@/db/queries/alerts";
import { configuredOperatorUserId } from "@/lib/auth/operator";

const Body = z.object({
  offerId: z.string().min(1).max(40),
});

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to ask for this.", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;
  if (!isLokiCloudOfferId(body.offerId)) return jsonError("That option is not on this page.", 400);

  const offer = LOKI_CLOUD_OFFERS.find((row) => row.id === body.offerId)!;
  const outcome = chooseOutcome(computeSalesAreOpen(), null);
  await saveRequest(userId, { kind: offer.id, note: offer.title });

  const ownerId = configuredOperatorUserId() || userId;
  try {
    await insertAlert({
      userId: ownerId,
      type: "compute_wanted",
      severity: "info",
      title: "Someone wants this",
      description: `${offer.title}. Nothing was charged.`,
      actionUrl: "/compute/more?tab=cloud",
    });
  } catch {
    // Inbox is best-effort: Choose still never charges.
  }

  return jsonOk({
    charged: outcome.charge,
    inbox: outcome.inbox,
    message: outcome.reason,
  });
}
