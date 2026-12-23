import { NextRequest } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { z } from "zod";
import { listOffers, saveOfferDraft } from "@/db/queries/compute-marketplace";
import {
  listingBlockedCopy,
  listingStateAfterSave,
  marketplaceOpen,
} from "@/lib/compute/marketplace-flags";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to see listings.", 401);
  const offers = await listOffers(userId);
  return jsonOk({
    offers,
    marketplaceOpen: marketplaceOpen(),
    listingBlocked: listingBlockedCopy(),
  });
}

const Body = z.object({
  machine: z.string().min(1).max(120),
  kind: z.enum(["team", "orbis", "listing"]),
  consent: z.boolean().optional(),
  goLive: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to save this.", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;

  if (body.kind === "listing" && body.goLive) {
    const state = listingStateAfterSave(marketplaceOpen(), "live");
    if (state !== "live") {
      const draft = await saveOfferDraft(userId, {
        machine: body.machine,
        owner: userId,
        kind: body.kind,
        consent: Boolean(body.consent),
      });
      if ("error" in draft) return jsonError(draft.error, 503);
      return jsonOk({
        offer: { ...draft, state: "draft" },
        live: false,
        message: listingBlockedCopy(),
      });
    }
  }

  if (body.kind === "orbis" && !body.consent) {
    return jsonError("Sharing on Orbis needs your consent.", 400);
  }

  const saved = await saveOfferDraft(userId, {
    machine: body.machine,
    owner: userId,
    kind: body.kind,
    consent: Boolean(body.consent),
  });
  if ("error" in saved) return jsonError(saved.error, 503);
  return jsonOk({
    offer: saved,
    live: saved.state === "live",
    message:
      saved.state === "live"
        ? "The listing is live."
        : body.kind === "listing"
          ? listingBlockedCopy()
          : "Saved. Nothing runs on your machine without the rules you set.",
  });
}
