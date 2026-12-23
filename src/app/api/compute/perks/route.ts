import { NextRequest } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { z } from "zod";
import { addPerk, listPerks, setPerkEmailOptIn } from "@/db/queries/compute-marketplace";
import { parsePerkDraft, perkAdvice } from "@/lib/compute/perks";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to see perks.", 401);
  const { perks, emailOptIn } = await listPerks(userId);
  return jsonOk({ perks, emailOptIn, advice: perkAdvice(perks, null) });
}

const AddBody = z.object({
  provider: z.string(),
  gives: z.string(),
  expiresAt: z.string(),
  cost: z.string(),
});

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to add a perk.", 401);
  const body = await readJsonBody(req, AddBody);
  if (body instanceof Response) return body;
  const draft = parsePerkDraft(body);
  if ("error" in draft) return jsonError(draft.error, 400);
  const saved = await addPerk(userId, draft);
  if ("error" in saved) return jsonError(saved.error, 503);
  return jsonOk({ perk: saved });
}

const OptBody = z.object({ emailOptIn: z.boolean() });

export async function PATCH(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Sign in to change this.", 401);
  const body = await readJsonBody(req, OptBody);
  if (body instanceof Response) return body;
  if (body.emailOptIn) {
    // Opt-in is stored. Loki still reads no provider email until a mail
    // source is connected; without the opt-in it never looks.
  }
  const emailOptIn = await setPerkEmailOptIn(userId, body.emailOptIn);
  return jsonOk({ emailOptIn });
}
