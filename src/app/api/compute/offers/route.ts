import { NextRequest } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { z } from "zod";
import { listOffers, saveOfferDraft } from "@/db/queries/compute-marketplace";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to see what you lend.", 401);
  return jsonOk({ offers: await listOffers(userId) });
}

const Body = z.object({
  machine: z.string().min(1).max(120),
  kind: z.enum(["team", "orbis"]),
  consent: z.boolean().optional(),
});

/** A wish to lend to the team or on Orbis. The marketplace has its own address: ../listings. */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to save this.", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;
  if (body.kind === "orbis" && !body.consent)
    return jsonError("Sharing on Orbis needs your consent.", 400);

  const saved = await saveOfferDraft(userId, {
    machine: body.machine,
    owner: userId,
    kind: body.kind,
    consent: Boolean(body.consent),
  });
  if ("error" in saved) return jsonError(saved.error, 503);
  return jsonOk({
    offer: saved,
    message: "Saved. Nothing runs on your machine without the rules you set.",
  });
}
